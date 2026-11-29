#!/usr/bin/env node
import { accessSync, constants, readFileSync, readdirSync, statSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AstBuilder, Errors, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin';
import { IdGenerator } from '@cucumber/messages';
import type { Feature } from '@cucumber/messages';
import { prettierFallback, resolveConfiguration, type Configuration } from './config.js';
import { DetailedError, Reporter, type OutputFormat } from './diagnostics.js';
import { formatFeature, UnsafeFormattingError } from './format.js';
import { checkLint } from './lint.js';
import { configure, rememberedConfiguration } from './configure.js';

function report(reporter: Reporter, path: string, error: unknown): void {
  if (error instanceof UnsafeFormattingError) {
    const source = readFileSync(path, 'utf8');
    reporter.report({ path, ...formattingDifference(source, error.formatted), message: error.message, category: 'format', rule: 'format-safety', severity: 'error' });
  } else if (error instanceof Errors.GherkinException) {
    if (error.errors) {
      for (const child of error.errors) report(reporter, path, child);
    } else {
      const line = error.location?.line ?? 1;
      const column = error.location?.column ?? 1;
      reporter.report({ path, line, column, rule: 'parse-error', severity: 'error', message: error.message.replace(/^\(\d+:\d+\):\s*/, '') });
    }
  } else {
    const systemCode = error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
    reporter.report({ path, rule: 'input-error', severity: 'error', message: error instanceof Error ? error.message : String(error), ...(systemCode ? { reason: 'filesystem', systemCode } : {}) });
  }
}

function formattingDifference(source: string, formatted: string): { line: number; column: number; message: string } {
  const actual = source.split('\n');
  const expected = formatted.split('\n');
  let index = 0;
  while (index < actual.length && index < expected.length && actual[index] === expected[index]) index++;
  const found = actual[index] ?? '';
  const wanted = expected[index] ?? '';
  if (wanted === '' && found !== '') return { line: index + 1, column: 1, message: 'Expected a blank line before this line' };
  if (found === '' && wanted !== '') return { line: index + 1, column: 1, message: 'Unexpected blank line' };
  let column = 0;
  while (column < found.length && column < wanted.length && found[column] === wanted[column]) column++;
  return { line: index + 1, column: column + 1, message: 'Formatting differs here' };
}

async function check(inputs: string[], config: Configuration, verbose: boolean, fix: boolean, reporter: Reporter): Promise<void> {
  const { checks, dictionary, spell: policies, stepTableHeader = false, tagLayout = 'preserve', printWidth = 120, tabWidth = 2, useTabs = false, lint } = config;
  let spelling: typeof import('./spell.js') | undefined;
  let fixes: import('./spell.js').SpellingFixes | undefined;
  let dictionaryChecked = false;
  let dictionaryAvailable = true;
  const checked: { feature?: Feature; source: string; path: string }[] = [];

  const seen = new Set<string>();
  async function visit(path: string): Promise<void> {
    try {
      const stat = statSync(path);
      if (stat.isFile() && !inputs.includes(path) && !path.endsWith('.feature')) return;
      const realPath = realpathSync(path);
      if (seen.has(realPath)) return;
      seen.add(realPath);
      if (stat.isDirectory()) {
        for (const entry of readdirSync(path).sort()) await visit(join(path, entry));
      } else if (stat.isFile()) {
        if (verbose) reporter.progress(`Parsing: ${path}`);
        const parser = new Parser(new AstBuilder(IdGenerator.incrementing()), new GherkinClassicTokenMatcher());
        let source = readFileSync(path, 'utf8');
        let document = parser.parse(source);
        if (checks.includes('format')) {
          if (verbose) reporter.progress(`Checking formatting: ${path}`);
          try {
            const formatted = formatFeature(source, document, tagLayout, { printWidth, tabWidth, useTabs });
            if (formatted !== source) {
              if (fix) { writeFileSync(path, formatted); reporter.fixed(`Formatted: ${path}`); source = formatted; document = parser.parse(source); }
              else reporter.report({ path, ...formattingDifference(source, formatted), category: 'format', rule: 'format', severity: 'error' });
            }
          } catch (error) { report(reporter, path, error); }
        }
        if (checks.includes('lint')) {
          if (verbose) reporter.progress(`Checking lint: ${path}`);
          try { checkLint(document, source, path, reporter, lint, checks.includes('spell')); }
          catch (error) { report(reporter, path, error); }
        }
        if (checks.includes('spell')) {
          if (!dictionaryChecked && dictionary) {
            dictionaryChecked = true;
            try {
              const info = statSync(dictionary);
              accessSync(dictionary, constants.R_OK | (info.isDirectory() ? constants.X_OK : 0));
            }
            catch (error) {
              dictionaryAvailable = false;
              const systemCode = error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
              reporter.report({ category: 'spell', path: dictionary, rule: 'dictionary-read', severity: 'error', reason: 'filesystem', systemCode, message: `Cannot read dictionary: ${error instanceof Error ? error.message : String(error)}` });
            }
          }
          if (!dictionaryAvailable) return;
          if (verbose) reporter.progress(`Checking spelling: ${path}`);
          spelling ??= await import('./spell.js');
          if (fix) fixes ??= new spelling.SpellingFixes(reporter);
          await spelling.checkSpelling(document.feature, source, path, dictionary, policies, reporter, fixes, stepTableHeader);
          if (fix) checked.push({ feature: document.feature, source, path });
        }
      }
    } catch (error) { report(reporter, path, error); }
  }
  for (const input of inputs) await visit(input);
  fixes?.apply();
  if (fix && spelling) for (const { feature, source, path } of checked) {
    try { await spelling.checkSpelling(feature, source, path, dictionary, policies, reporter, undefined, stepTableHeader); }
    catch (error) { report(reporter, path, error); }
  }
}

const usage = `Usage: cuke <command> [options] [files or directories...]
       cuke check [format|lint|spell ...] [options] [files or directories...]

Commands:
  configure             Configure cuke interactively
  format                Format feature files in place
  lint                  Check Gherkin style and structure
  spell                 Check spelling
  check                 Run configured checks, or select checks by name

For check, select any combination of format, lint, and spell before the paths.
Without check names, the configured checks run.

Options:
  --config <file>       Use a YAML configuration file
  --dictionary <path>   Use a custom dictionary directory or file
  --fix                 Apply available fixes
  --json                Output diagnostics as JSON
  --limit <number>      Maximum diagnostics to display (default: 100)
  --verbose             Show checks as they start
  --help                Show this help
  --                    Treat remaining arguments as paths`;

if (process.argv[2] === 'configure') {
  try { await configure(process.argv.slice(3)); }
  catch (error) { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; }
} else if (['check', 'format', 'spell', 'lint'].includes(process.argv[2]) && process.argv.length === 4 && process.argv[3] === '--help') {
  console.log(usage);
} else if (['check', 'format', 'spell', 'lint'].includes(process.argv[2])) {
  const formatting = process.argv[2] === 'format';
  let format: OutputFormat = 'human';
  const errorFormat: OutputFormat = process.argv.slice(3).includes('--json') ? 'json' : 'human';
  try {
    const inputs: string[] = [];
    let config: string | undefined;
    const selectedChecks: string[] = [];
    let pathsStarted = false;
    let pathsOnly = false;
    let dictionary: string | undefined;
    let verbose = false;
    let fix = formatting;
    let limit: number | undefined;
    const args = process.argv.slice(3);
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (pathsOnly) inputs.push(arg);
      else if (arg === '--') { pathsOnly = true; pathsStarted = true; }
      else if (arg === '--verbose') verbose = true;
      else if (arg === '--fix') fix = true;
      else if (arg === '--json') format = 'json';
      else if (arg === '--config' || arg === '--dictionary' || arg === '--limit') {
        const value = args[++i];
        if (!value || value.startsWith('--')) throw new DetailedError(`${arg} requires a value`, { reason: 'missing-option-value', option: arg });
        if (arg === '--limit') {
          if (!/^\d+$/u.test(value) || !Number.isSafeInteger(Number(value))) throw new DetailedError('--limit must be a nonnegative integer', { reason: 'invalid-option-value', option: arg, value });
          limit = Number(value);
        } else if (arg === '--config') config = value;
        else if (arg === '--dictionary') dictionary = value;

      } else if (arg.startsWith('-')) throw new DetailedError(`Unknown option: ${arg}`, { reason: 'unknown-option', option: arg });
      else if (process.argv[2] === 'check' && !pathsStarted && ['spell', 'lint', 'format'].includes(arg)) selectedChecks.push(arg);
      else { pathsStarted = true; inputs.push(arg); }
    }
    const configPath = config ?? rememberedConfiguration();
    const selected = resolveConfiguration(configPath, process.argv[2] === 'check' ? (selectedChecks.length ? selectedChecks : undefined) : [process.argv[2]]);
    if (configPath === undefined && selected.checks.includes('format')) Object.assign(selected, prettierFallback());
    const reporter = new Reporter(format, limit ?? selected.diagnosticLimit ?? 100);
    await check(inputs, { ...selected, dictionary: dictionary ?? selected.dictionary }, verbose, fix, reporter);
    reporter.finish();
  } catch (error) {
    const reporter = new Reporter(errorFormat, 100);
    reporter.report({ rule: 'configuration-error', severity: 'error', message: error instanceof Error ? error.message : String(error), ...(error instanceof DetailedError ? error.details : {}) });
    reporter.finish();
  }
} else if (process.argv.length === 2 || process.argv[2] === '--help') {
  console.log(usage);
} else {
  console.error(`Unknown command: ${process.argv[2]}`);
  process.exitCode = 1;
}
