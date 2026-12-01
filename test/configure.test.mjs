import { test, assert } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';
import { workspace, outdent } from './fixtures.mjs';

const cli = resolve('dist/cli.js');
const driver = resolve('test/terminal.py');
function environment(dir) { return { ...process.env, HOME: dir, XDG_CONFIG_HOME: join(dir, 'settings'), TERM: 'xterm' }; }
function cuke(dir, ...args) {
  return spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8', env: environment(dir) });
}
function wizard(dir, steps, ...args) {
  if (!steps.some(([prompt]) => prompt === 'What would you like to configure?')) {
    const index = steps[0]?.[0] === 'Configuration file' ? 1 : 0;
    const prompts = steps.map(([prompt]) => prompt);
    const needed = [true, true, prompts.includes('Tag layout'), prompts.includes('Text rules'), prompts.includes('Structure rules'), prompts.includes('Tag rules'), prompts.includes('Name rules'), prompts.includes('Custom dictionary path')];
    const selection = needed.map((chosen, i) => `${i ? '\u001b[B' : ''}${chosen ? ' ' : ''}`).join('') + '\r';
    steps = [...steps.slice(0, index), ['What would you like to configure?', selection], ...steps.slice(index)];
  }
  const result = spawnSync('python3', [driver], { input: JSON.stringify({ command: [process.execPath, cli, 'configure', ...args], cwd: dir, env: environment(dir), steps }), encoding: 'utf8' });
  assert.strictEqual(result.status, 0, result.stderr);
  const response = JSON.parse(result.stdout);
  assert.deepEqual(response.remaining, [], response.output);
  return response;
}
const down = '\u001b[B';

test('skips spelling questions when spelling is deselected and remembers the configuration', () => {
  const dir = workspace();
  writeFileSync(join(dir, '.cuke.yml'), outdent`
    # Team settings
    checks: [spell]
    diagnostics:
      limit: 17
  `);
  const result = wizard(dir, [['Configuration file', '\r'], ['Checks to run by default', `${down}${down} \r`], ['Step data tables have a header row?', '\r']]);
  assert.strictEqual(result.status, 0, result.output);
  assert.match(result.output, /Saved and selected configuration: \.cuke\.yml/);
  assert.notMatch(result.output, /Custom dictionary path|Specification language|spelling language overrides/);
  const yaml = readFileSync(join(dir, '.cuke.yml'), 'utf8');
  assert.match(yaml, /# Team settings/);
  assert.match(yaml, /limit: 17/);
  writeFileSync(join(dir, 'sample.feature'), 'Feature: florple\n');
  assert.strictEqual(cuke(dir, 'check', 'sample.feature').status, 0);
  assert.match(cuke(dir, 'configure', '--show').stdout, /\.cuke\.yml/);
});

test('offers all overrides together and checks selected table values in two languages', () => {
  const dir = workspace();
  mkdirSync(join(dir, 'dictionary'));
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    dictionary: dictionary
    spell:
      docStrings:
        locale: en-GB
  `);
  const result = wizard(dir, [
    ['Checks to run by default', '\r'],
    ['Step data tables have a header row?', '\r'],
    ['Custom dictionary path', '\r'],
    ['Specification language for English', '\r'],
    ['Which spelling language overrides', `${down}${down}${down}${down} \r`],
    ['Step data tables: languages', `${down}${down} \r`],
    ['Docstrings: languages', '\r'],
  ], '--config', 'cuke.yml');
  assert.strictEqual(result.status, 0, result.output);
  assert.notMatch(result.output, /Specification language for German|fix dictionary name/);
  // Terminal output contains ANSI escape sequences.
  // oxlint-disable-next-line eslint/no-control-regex
  const plain = result.output.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
  assert.match(plain, /Step data tables: languages\s*\n[^\n]*English \(United States\), German/);
  assert.match(plain, /> All tables/);
  assert.match(plain, /> > Step data tables/);
  assert.match(plain, /> > Examples tables/);
  assert.match(plain, /> Docstrings/);
  assert.notMatch(plain, /> > Step data tables: languages/);
  assert.match(readFileSync(join(dir, 'cuke.yml'), 'utf8'), /locale: en-GB/);
  writeFileSync(join(dir, 'sample.feature'), outdent`
    Feature: Account
      Scenario: Transfer
        Given a station
          | Bahnsteig | florple |
  `);
  const checked = cuke(dir, 'check', '--config', 'cuke.yml', '--fix', 'sample.feature');
  assert.strictEqual(checked.status, 0, checked.stderr);
  assert.match(readFileSync(join(dir, 'dictionary', 'en.dic'), 'utf8'), /florple/);
});

test('the default dictionary is relative to the working directory even for a nested config', () => {
  const dir = workspace();
  mkdirSync(join(dir, 'config'));
  mkdirSync(join(dir, 'spellchecker'));
  writeFileSync(join(dir, 'spellchecker', 'terms.dic'), 'florple\n');
  const configured = wizard(dir, [
    ['Checks to run by default', '\r'], ['Step data tables have a header row?', '\r'], ['Custom dictionary path', '\r'],
    ['Specification language for English', '\r'], ['Which spelling language overrides', '\r'],
  ], '--config', 'config/cuke.yml');
  assert.strictEqual(configured.status, 0, configured.output);
  assert.strictEqual(parse(readFileSync(join(dir, 'config', 'cuke.yml'), 'utf8')).dictionary, 'spellchecker');
  writeFileSync(join(dir, 'sample.feature'), 'Feature: florple\n');
  assert.strictEqual(cuke(dir, 'check', 'sample.feature').status, 0);
});

test('the wizard records the step table header convention', () => {
  const dir = workspace();
  const result = wizard(dir, [
    ['Checks to run by default', '\r'], ['Step data tables have a header row?', '\u001b[D\r'],
    ['Custom dictionary path', '\r'], ['Specification language for English', '\r'],
    ['Which spelling language overrides', '\r'],
  ], '--config', 'cuke.yml');
  assert.strictEqual(result.status, 0, result.output);
  assert.strictEqual(parse(readFileSync(join(dir, 'cuke.yml'), 'utf8')).tables.stepHeader, true);
});

test('explicit config overrides remembered config and clear removes the selection', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'first.yml'), 'checks: []\n');
  writeFileSync(join(dir, 'second.yml'), 'checks: [spell]\n');
  writeFileSync(join(dir, 'sample.feature'), 'Feature: florple\n');
  const configured = wizard(dir, [['Checks to run by default', '\r'], ['Step data tables have a header row?', '\r']], '--config', 'first.yml');
  assert.strictEqual(configured.status, 0, configured.output);
  assert.strictEqual(cuke(dir, 'check', 'sample.feature').status, 0);
  assert.notStrictEqual(cuke(dir, 'check', '--config', 'second.yml', 'sample.feature').status, 0);
  assert.strictEqual(cuke(dir, 'configure', '--clear').status, 0);
  assert.match(cuke(dir, 'configure', '--show').stdout, /No configuration selected/);
});

test('escape leaves the file and remembered configuration untouched', () => {
  const dir = workspace();
  writeFileSync(join(dir, '.cuke.yml'), 'checks: []\n');
  const result = wizard(dir, [['Checks to run by default', '\u001b']], '--config', '.cuke.yml');
  assert.notStrictEqual(result.status, 0);
  assert.strictEqual(readFileSync(join(dir, '.cuke.yml'), 'utf8'), 'checks: []\n');
  assert.match(cuke(dir, 'configure', '--show').stdout, /No configuration selected/);
});

test('configures lint rule severities and preserves inherited settings', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'base.yml'), outdent`
    checks: [lint]
    lint:
      rules:
        comment: error
      commentExceptions: ['^# TODO:']
  `);
  writeFileSync(join(dir, 'cuke.yml'), 'extends: base.yml\n');
  const result = wizard(dir, [
    ['Checks to run by default', '\r'],
    ['Step data tables have a header row?', '\r'],
    ['Text rules', `${down} \r`],
    ['Text rules: select warnings (instead of errors)', '\r'],
    ['Structure rules', '\r'],
    ['Structure rules: select warnings (instead of errors)', ' \r'],
    ['Tag rules', '\r'], ['Tag rules: select warnings (instead of errors)', '\r'],
    ['Name rules', '\r'],
  ], '--config', 'cuke.yml');
  assert.strictEqual(result.status, 0, result.output);
  const settings = parse(readFileSync(join(dir, 'cuke.yml'), 'utf8'));
  assert.deepEqual(settings, { extends: 'base.yml', lint: { rules: { 'unterminated-quote': 'off', 'empty-scenario': 'warning' } } });
  writeFileSync(join(dir, 'sample.feature'), 'Feature: Example\n  # note\n  Scenario: Empty\n');
  const check = cuke(dir, 'lint', '--config', 'cuke.yml', 'sample.feature');
  assert.match(check.stderr, /\[error, comment\]/);
  assert.match(check.stderr, /\[warning, empty-scenario\]/);
});

test('configures formatting, lint and spelling in order and can re-enable a rule', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    checks: [format, lint, spell]
    lint:
      rules:
        comment: off
  `);
  const result = wizard(dir, [
    ['Checks to run by default', '\r'], ['Step data tables have a header row?', '\r'],
    ['Tag layout', '\r'], ['Line width', '\r'], ['Indentation width', '\r'], ['Use tabs for indentation?', '\r'],
    ['Text rules', ' \r'], ['Text rules: select warnings (instead of errors)', '\r'],
    ['Structure rules', '\r'], ['Structure rules: select warnings (instead of errors)', '\r'],
    ['Tag rules', '\r'], ['Tag rules: select warnings (instead of errors)', '\r'], ['Name rules', '\r'],
    ['Custom dictionary path', '\r'], ['Specification language for English', '\r'],
    ['Which spelling language overrides', '\r'],
  ], '--config', 'cuke.yml');
  assert.strictEqual(result.status, 0, result.output);
  assert.strictEqual(parse(readFileSync(join(dir, 'cuke.yml'), 'utf8')).lint.rules.comment, 'error');
});

test('groups name rules in the wizard', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    checks: [lint]
    lint:
      rules:
        restricted-pattern: off
        spelling-option: off
        comment: off
        unterminated-quote: off
        empty-scenario: off
        keyword-in-prose: off
        feature-name: warning
  `);
  const result = wizard(dir, [
    ['Checks to run by default', '\r'],
    ['Step data tables have a header row?', '\r'],
    ['Text rules', '\r'], ['Structure rules', '\r'], ['Tag rules', '\r'],
    ['Name rules', `${down.repeat(4)} \r`],
    ['Name rules: select warnings (instead of errors)', '\r'],
  ], '--config', 'cuke.yml');
  assert.strictEqual(result.status, 0, result.output);
  assert.match(result.output, /Match Feature names to filenames, when present/);
  assert.match(result.output, /Disallow duplicate Scenario names, when present/);
  assert.match(result.output, /Check capitalization, when a name is present/);
  assert.equal(parse(readFileSync(join(dir, 'cuke.yml'), 'utf8')).lint.rules['duplicate-scenario-name'], 'error');
  assert.notMatch(result.output, /name length/i);
});

test('configures scenario size and minimum example limits in the wizard', () => {
  const dir = workspace();
  writeFileSync(join(dir, '.cuke.yml'), outdent`
    checks: [lint]
    lint:
      rules:
        scenario-size: error
        minimum-examples: warning
      maxScenarioSteps: 12
      maxBackgroundSteps: 8
      minimumExampleRows: 3
  `);
  wizard(dir, [
    ['Checks to run by default', '\r'], ['Step data tables have a header row?', '\r'],
    ['Text rules', '\r'], ['Text rules: select warnings (instead of errors)', '\r'],
    ['Structure rules', '\r'], ['Structure rules: select warnings (instead of errors)', '\r'],
    ['Tag rules', '\r'], ['Tag rules: select warnings (instead of errors)', '\r'], ['Name rules', '\r'],
    ['Maximum steps in a Scenario', '\u001515\r'], ['Maximum steps in a Background', '\u001510\r'],
    ['Minimum Examples rows per Scenario Outline', '\u00154\r'],
  ], '--config', '.cuke.yml');
  const config = parse(readFileSync(join(dir, '.cuke.yml'), 'utf8'));
  assert.equal(config.lint.maxScenarioSteps, 15);
  assert.equal(config.lint.maxBackgroundSteps, 10);
  assert.equal(config.lint.minimumExampleRows, 4);
  assert.equal(config.lint.rules['minimum-examples'], 'warning');
});

test('edits tag rules without changing other sections', () => {
  const dir = workspace();
  writeFileSync(join(dir, '.cuke.yml'), outdent`
    # Keep this comment
    checks: [lint]
    lint:
      rules:
        comment: error
        scenario-size: warning
        restricted-tag: error
        quotation-style: warning
      restrictedTags: ['@blocked']
      maxScenarioSteps: 8
    format:
      printWidth: 90
  `);
  const result = wizard(dir, [
    ['What would you like to configure?', `${down.repeat(5)} \r`],
    ['Tag rules', ' \r'], ['Tag rules: select warnings (instead of errors)', '\r'],
  ], '--config', '.cuke.yml');
  assert.notMatch(result.output, /Checks to run by default|Maximum steps/);
  const text = readFileSync(join(dir, '.cuke.yml'), 'utf8');
  const config = parse(text);
  assert.include(text, '# Keep this comment');
  assert.equal(config.lint.rules['duplicate-tag'], 'error');
  assert.equal(config.lint.rules.comment, 'error');
  assert.equal(config.lint.rules['scenario-size'], 'warning');
  assert.equal(config.lint.rules['restricted-tag'], 'error');
  assert.equal(config.lint.rules['quotation-style'], 'warning');
  assert.deepEqual(config.lint.restrictedTags, ['@blocked']);
  assert.equal(config.lint.maxScenarioSteps, 8);
  assert.equal(config.format.printWidth, 90);
});

