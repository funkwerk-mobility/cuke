import { test, assert } from 'vitest';
import { mkdirSync, writeFileSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { workspace, run, outdent } from './fixtures.mjs';

test('JSON diagnostics contain locations, descriptive rules and severity', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'sample.feature'), outdent`
    Feature: Account
      Scenario: Transfer
        Given an acount
  `);
  const result = run(dir, '--json', 'sample.feature');
  assert.notStrictEqual(result.status, 0);
  assert.strictEqual(result.stderr, '');
  const report = JSON.parse(result.stdout);
  assert.deepStrictEqual(report.diagnostics, [{ category: 'spell', path: 'sample.feature', line: 3, column: 14, rule: 'unknown-word', severity: 'error', word: 'acount' }]);
  assert.strictEqual(report.total, 1);
  assert.notProperty(report, 'hidden');
});

test('JSON forbidden-word diagnostics expose the forbidden word', () => {
  const dir = workspace();
  mkdirSync(join(dir, 'dictionary'));
  writeFileSync(join(dir, 'dictionary', 'terms.dic'), '!account\n');
  writeFileSync(join(dir, 'sample.feature'), 'Feature: Account\n');
  const result = run(dir, '--json', '--dictionary', 'dictionary', 'sample.feature');
  const finding = JSON.parse(result.stdout).diagnostics[0];
  assert.strictEqual(finding.rule, 'forbidden-word');
  assert.strictEqual(finding.word, 'Account');
  assert.notProperty(finding, 'message');
});

test('reports parse errors and continues checking other files in JSON', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'bad.feature'), outdent`
    # language: unknown
    Feature: Bad
  `);
  writeFileSync(join(dir, 'spelling.feature'), 'Feature: acount\n');
  const result = run(dir, '--json', 'bad.feature', 'spelling.feature');
  assert.notStrictEqual(result.status, 0);
  const report = JSON.parse(result.stdout);
  assert.deepStrictEqual(report.diagnostics.map(item => item.rule), ['parse-error', 'unknown-word']);
  assert.strictEqual(report.diagnostics[0].line, 1);
});

test('JSON remains parseable when fixes and verbose output are enabled', () => {
  const dir = workspace();
  mkdirSync(join(dir, 'dictionary'));
  writeFileSync(join(dir, 'sample.feature'), 'Feature: florple\n');
  const result = run(dir, '--json', '--verbose', '--fix', '--dictionary', 'dictionary', 'sample.feature');
  assert.strictEqual(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.strictEqual(report.total, 0);
  assert.match(report.fixes[0], /florple.*en\.dic/);
  assert.match(result.stderr, /Checking spelling/);
});

test('limits displayed diagnostics while counting hidden findings', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    diagnostics:
      limit: 1
  `);
  writeFileSync(join(dir, 'sample.feature'), outdent`
    Feature: florple
      Scenario: quabble
  `);
  const result = run(dir, '--config', 'cuke.yml', 'sample.feature');
  assert.notStrictEqual(result.status, 0);
  assert.match(result.stderr, /florple/);
  assert.notMatch(result.stderr, /quabble/);
  assert.match(result.stderr, /1 additional diagnostic not shown/);
  const json = run(dir, '--config', 'cuke.yml', '--json', '--limit', '0', 'sample.feature');
  assert.notStrictEqual(json.status, 0);
  const report = JSON.parse(json.stdout);
  assert.strictEqual(report.diagnostics.length, 2);
  assert.strictEqual(report.total, 2);
  assert.notProperty(report, 'hidden');
});

test('reports configuration errors as JSON when JSON output was selected', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    diagnostics:
      limit: -1
  `);
  const result = run(dir, '--json', '--config', 'cuke.yml');
  assert.notStrictEqual(result.status, 0);
  assert.strictEqual(result.stderr, '');
  const report = JSON.parse(result.stdout);
  assert.strictEqual(report.diagnostics[0].rule, 'configuration-error');
  assert.notProperty(report.diagnostics[0], 'message');
  assert.strictEqual(report.diagnostics[0].reason, 'invalid-setting');
  assert.strictEqual(report.diagnostics[0].setting, 'diagnostics.limit');
  assert.strictEqual(report.diagnostics[0].constraint, 'nonnegative-integer');
  assert.strictEqual(report.diagnostics[0].value, -1);
});

test('reports argument errors as JSON even when the format option follows them', () => {
  const dir = workspace();
  const result = run(dir, '--bogus', '--json');
  assert.notStrictEqual(result.status, 0);
  assert.strictEqual(result.stderr, '');
  assert.strictEqual(JSON.parse(result.stdout).diagnostics[0].rule, 'configuration-error');
});

test('reports an invalid spelling tag once in a fix run', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'sample.feature'), outdent`
    @spellchecker-ignore=invalid
    Feature: Account
  `);
  const result = run(dir, '--json', '--fix', 'sample.feature');
  assert.notStrictEqual(result.status, 0);
  const report = JSON.parse(result.stdout);
  assert.strictEqual(report.diagnostics.filter(item => item.rule === 'spelling-option').length, 1);
});

test('JSON identifies format, lint and spelling diagnostics by category', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'sample.feature'), outdent`
    Feature: Account

      # A comment
      Scenario:  Transfer
        Given an acount
  `);
  const result = run(dir, 'format', 'lint', 'spell', '--json', 'sample.feature');
  const diagnostics = JSON.parse(result.stdout).diagnostics;
  for (const [rule, category] of [['format', 'format'], ['comment', 'lint'], ['unknown-word', 'spell']]) {
    assert.strictEqual(diagnostics.find(item => item.rule === rule)?.category, category);
  }
});

test('JSON distinguishes command arguments, configuration files and input failures structurally', () => {
  const dir = workspace();
  const unknown = JSON.parse(run(dir, '--bogus', '--json').stdout).diagnostics[0];
  assert.deepEqual(unknown, { rule: 'configuration-error', severity: 'error', reason: 'unknown-option', option: '--bogus' });
  const missing = JSON.parse(run(dir, '--config', 'missing.yml', '--json').stdout).diagnostics[0];
  assert.strictEqual(missing.reason, 'configuration-read');
  assert.strictEqual(missing.configFile, join(realpathSync(dir), 'missing.yml'));
  assert.strictEqual(missing.systemCode, 'ENOENT');
  assert.notProperty(missing, 'message');
  const input = JSON.parse(run(dir, '--json', 'missing.feature').stdout).diagnostics[0];
  assert.strictEqual(input.reason, 'filesystem');
  assert.strictEqual(input.systemCode, 'ENOENT');
  assert.strictEqual(input.path, 'missing.feature');
  assert.notProperty(input, 'message');
});

test('JSON describes formatting differences and lint context structurally', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'sample.feature'), outdent`
    Feature: Account
      Scenario:  Empty
        Example: Example in prose
          Given an account
  `);
  const result = run(dir, 'format', 'lint', '--json', 'sample.feature');
  const findings = JSON.parse(result.stdout).diagnostics;
  const format = findings.find(finding => finding.rule === 'format');
  assert.strictEqual(format.reason, 'missing-blank-line');
  const empty = findings.find(finding => finding.rule === 'empty-scenario');
  assert.strictEqual(empty.suspiciousLine, 3);
  assert.strictEqual(empty.suspiciousKeyword, 'Example');
  for (const finding of findings) assert.notProperty(finding, 'message');
  const human = run(dir, 'format', 'lint', 'sample.feature');
  assert.match(human.stderr, /Scenario has no steps; line 3: Example may be prose/);
});

test('JSON describes invalid spelling tags without parsing their messages', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'sample.feature'), outdent`
    @spellchecker-ignore=invalid
    Feature: Account
  `);
  const finding = JSON.parse(run(dir, 'lint', '--json', 'sample.feature').stdout).diagnostics.find(item => item.rule === 'spelling-option');
  assert.strictEqual(finding.tag, '@spellchecker-ignore=invalid');
  assert.strictEqual(finding.reason, 'invalid-exclusion');
  assert.notProperty(finding, 'message');
});


test('writes a self-contained HTML report with all diagnostics and safely embedded data', () => {
  const dir = workspace();
  writeFileSync(join(dir, '<sample.feature'), 'This is not Gherkin\n');
  const result = run(dir, 'lint', '--html', 'output.html', '--limit', '0', '<sample.feature');
  assert.strictEqual(result.stdout, '');
  const html = readFileSync(join(dir, 'output.html'), 'utf8');
  const data = JSON.parse(html.match(/<script id="report-data" type="application\/json">(.*?)<\/script>/u)[1]);
  assert.isAbove(data.diagnostics.length, 0);
  assert.include(html, '\\u003csample.feature');
  assert.strictEqual(data.diagnostics[0].path, '<sample.feature');
  assert.strictEqual(data.total, data.diagnostics.length);
  assert.strictEqual(result.status, data.diagnostics.some(d => d.severity === 'error') ? 1 : 0);
});

test('requires an HTML filename and rejects conflicting output formats', () => {
  const dir = workspace();
  assert.notStrictEqual(run(dir, '--html').status, 0);
  assert.notStrictEqual(run(dir, '--html', 'out.html', '--json').status, 0);
  assert.notStrictEqual(run(dir, '--json', '--html', 'out.html').status, 0);
});
