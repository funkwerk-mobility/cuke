#!/usr/bin/env node
import { prettierFallback, resolveConfiguration } from './config.js';
import { DetailedError, Reporter, type OutputFormat } from './diagnostics.js';
import { configure, localConfiguration, rememberedConfiguration } from './configure.js';
import { check } from './runner.js';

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
  --html <file>         Write a self-contained HTML report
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
  let htmlFile: string | undefined;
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
      else if (arg === '--json') {
        if (format === 'html') throw new DetailedError('--json and --html cannot be combined', { reason: 'invalid-option-value', option: arg });
        format = 'json';
      }
      else if (arg === '--config' || arg === '--dictionary' || arg === '--limit' || arg === '--html') {
        const value = args[++i];
        if (!value || value.startsWith('--')) throw new DetailedError(`${arg} requires a value`, { reason: 'missing-option-value', option: arg });
        if (arg === '--html') {
          if (format === 'json') throw new DetailedError('--json and --html cannot be combined', { reason: 'invalid-option-value', option: arg });
          format = 'html';
          htmlFile = value;
        } else if (arg === '--limit') {
          if (!/^\d+$/u.test(value) || !Number.isSafeInteger(Number(value))) throw new DetailedError('--limit must be a nonnegative integer', { reason: 'invalid-option-value', option: arg, value });
          limit = Number(value);
        } else if (arg === '--config') config = value;
        else if (arg === '--dictionary') dictionary = value;

      } else if (arg.startsWith('-')) throw new DetailedError(`Unknown option: ${arg}`, { reason: 'unknown-option', option: arg });
      else if (process.argv[2] === 'check' && !pathsStarted && ['spell', 'lint', 'format'].includes(arg)) selectedChecks.push(arg);
      else { pathsStarted = true; inputs.push(arg); }
    }
    const configPath = config ?? localConfiguration() ?? rememberedConfiguration();
    const selected = resolveConfiguration(configPath, process.argv[2] === 'check' ? (selectedChecks.length ? selectedChecks : undefined) : [process.argv[2]]);
    if (configPath === undefined && selected.checks.includes('format')) Object.assign(selected, prettierFallback());
    const reporter = new Reporter(format, limit ?? selected.diagnosticLimit ?? 100, htmlFile);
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
