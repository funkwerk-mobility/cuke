import { accessSync, constants, readFileSync, readdirSync, statSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AstBuilder, Errors, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin';
import { IdGenerator, type GherkinDocument } from '@cucumber/messages';
import type { Configuration } from './config.js';
import { Reporter } from './diagnostics.js';
import { formatFeature, UnsafeFormattingError } from './format.js';
import { checkLint } from './lint.js';

// A context always pairs an AST with the exact source from which it was parsed.
class FeatureContext {
  private constructor(readonly path: string, readonly source: string, readonly document: GherkinDocument) {}

  static read(path: string): FeatureContext {
    return FeatureContext.parse(path, readFileSync(path, 'utf8'));
  }

  private static parse(path: string, source: string): FeatureContext {
    const parser = new Parser(new AstBuilder(IdGenerator.incrementing()), new GherkinClassicTokenMatcher());
    return new FeatureContext(path, source, parser.parse(source));
  }

  withSource(source: string): FeatureContext {
    return FeatureContext.parse(this.path, source);
  }
}

function report(reporter: Reporter, path: string, error: unknown): void {
  if (error instanceof UnsafeFormattingError) {
    const source = readFileSync(path, 'utf8');
    const { reason: difference, ...location } = formattingDifference(source, error.formatted);
    reporter.report({ path, ...location, reason: error.reason, difference, message: error.message, category: 'format', rule: 'format-safety', severity: 'error' });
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

function formattingDifference(source: string, formatted: string): { line: number; column: number; reason: string } {
  const actual = source.split('\n');
  const expected = formatted.split('\n');
  let index = 0;
  while (index < actual.length && index < expected.length && actual[index] === expected[index]) index++;
  const found = actual[index] ?? '';
  const wanted = expected[index] ?? '';
  if (wanted === '' && found !== '') return { line: index + 1, column: 1, reason: 'missing-blank-line' };
  if (found === '' && wanted !== '') return { line: index + 1, column: 1, reason: 'unexpected-blank-line' };
  let column = 0;
  while (column < found.length && column < wanted.length && found[column] === wanted[column]) column++;
  return { line: index + 1, column: column + 1, reason: 'difference' };
}

export async function check(inputs: string[], config: Configuration, verbose: boolean, fix: boolean, reporter: Reporter): Promise<void> {
  const { checks, dictionary, spell: policies, stepTableHeader = false, tagLayout = 'preserve', printWidth = 120, tabWidth = 2, useTabs = false, lint } = config;
  let spelling: typeof import('./spell.js') | undefined;
  let fixes: import('./spell.js').SpellingFixes | undefined;
  let dictionaryChecked = false;
  let dictionaryAvailable = true;
  const checked: FeatureContext[] = [];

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
        let context = FeatureContext.read(path);
        if (checks.includes('format')) {
          if (verbose) reporter.progress(`Checking formatting: ${path}`);
          try {
            const formatted = formatFeature(context.source, context.document, tagLayout, { printWidth, tabWidth, useTabs });
            if (formatted !== context.source) {
              if (fix) { writeFileSync(path, formatted); reporter.fixed(`Formatted: ${path}`); context = context.withSource(formatted); }
              else reporter.report({ path, ...formattingDifference(context.source, formatted), category: 'format', rule: 'format', severity: 'error' });
            }
          } catch (error) { report(reporter, path, error); }
        }
        if (checks.includes('lint')) {
          if (verbose) reporter.progress(`Checking lint: ${path}`);
          try { checkLint(context.document, context.source, context.path, reporter, lint, checks.includes('spell')); }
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
          await spelling.checkSpelling(context.document.feature, context.source, context.path, dictionary, policies, reporter, fixes, stepTableHeader);
          if (fix) checked.push(context);
        }
      }
    } catch (error) { report(reporter, path, error); }
  }
  for (const input of inputs) await visit(input);
  fixes?.apply();
  if (fix && spelling) for (const context of checked) {
    try { await spelling.checkSpelling(context.document.feature, context.source, context.path, dictionary, policies, reporter, undefined, stepTableHeader); }
    catch (error) { report(reporter, context.path, error); }
  }
}

