import { test, assert } from 'vitest';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { workspace, run, outdent } from './fixtures.mjs';

test('finds configured patterns in Then steps and their conjunctions without inspecting quoted text', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    lint:
      patterns:
        - pattern: '\\bshould\\b'
          regions: [step]
          stepKinds: [then]
          severity: warning
          includeQuoted: false
  `);
  writeFileSync(join(dir, 'example.feature'), outdent`
    Feature: Eating cucumbers
      Scenario: Eating
        Given I should eat
        Then I should eat
        And "should" is displayed
        And I should share
  `);
  const result = run(dir, 'lint', '--config', 'cuke.yml', '--json', 'example.feature');
  assert.strictEqual(result.status, 0, result.stderr);
  assert.deepStrictEqual(JSON.parse(result.stdout).diagnostics.map(({ line, column, rule, severity }) => ({ line, column, rule, severity })), [
    { line: 4, column: 12, rule: 'restricted-pattern', severity: 'warning' },
    { line: 6, column: 11, rule: 'restricted-pattern', severity: 'warning' },
  ]);
});

test('checks backticks in prose and honors quoted-content and case settings', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    lint:
      patterns:
        - { pattern: '\`', regions: [prose], severity: error }
        - { pattern: forbid, regions: [prose], includeQuoted: true, ignoreCase: true, severity: warning }
  `);
  writeFileSync(join(dir, 'example.feature'), outdent`
    Feature: Eating cucumbers
      Please use \`backticks\` and "FORBID".
      Scenario: Eating
        Given an account
  `);
  const result = run(dir, 'lint', '--config', 'cuke.yml', '--json', 'example.feature');
  const findings = JSON.parse(result.stdout).diagnostics;
  assert.strictEqual(result.status, 1);
  assert.deepStrictEqual(findings.map(({ line, column, severity }) => ({ line, column, severity })), [
    { line: 2, column: 14, severity: 'error' },
    { line: 2, column: 24, severity: 'error' },
    { line: 2, column: 31, severity: 'warning' },
  ]);
});

test('uses localized conjunctions and isolates the effective step kind', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    lint:
      patterns:
        - { pattern: sollte, regions: [step], stepKinds: [then], severity: error }
  `);
  writeFileSync(join(dir, 'example.feature'), outdent`
    # language: de
    Funktionalität: Essen
      Szenario: Essen
        Angenommen ich sollte essen
        Dann ich sollte essen
        Und ich sollte teilen
        Wenn ich sollte kochen
        Aber ich sollte warten
  `);
  const result = run(dir, 'lint', '--config', 'cuke.yml', '--json', 'example.feature');
  assert.strictEqual(result.status, 1);
  assert.deepStrictEqual(JSON.parse(result.stdout).diagnostics.map(item => item.line), [5, 6]);
});

test('reports matched text and expression in JSON and respects off severity', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    lint:
      patterns:
        - { pattern: should, regions: [step], severity: error }
        - { pattern: should, regions: [step], severity: off }
  `);
  writeFileSync(join(dir, 'example.feature'), 'Feature: Account\n  Scenario: Example\n    Then should work\n');
  const result = run(dir, 'lint', '--config', 'cuke.yml', '--json', 'example.feature');
  const findings = JSON.parse(result.stdout).diagnostics;
  assert.strictEqual(findings.length, 1);
  assert.include(findings[0], { pattern: 'should', match: 'should', severity: 'error' });
});

test('validates regular expressions and rejects invalid regions', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), "lint:\n  patterns:\n    - { pattern: '[', regions: [step] }\n");
  const result = run(dir, 'lint', '--config', 'cuke.yml', '--json');
  assert.strictEqual(result.status, 1);
  assert.strictEqual(JSON.parse(result.stdout).diagnostics[0].rule, 'configuration-error');
});

test('targets titles, tables and docstrings without matching unrelated text', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    lint:
      patterns:
        - { pattern: target, regions: [title, table, docstring] }
  `);
  writeFileSync(join(dir, 'example.feature'), outdent`
    Feature: target
      target in prose
      Scenario: Example
        Given target in step
          | target |
        Then content
          """
          target
          """
  `);
  const result = run(dir, 'lint', '--config', 'cuke.yml', '--json', 'example.feature');
  assert.strictEqual(result.status, 0);
  assert.deepStrictEqual(JSON.parse(result.stdout).diagnostics.map(item => item.line), [1, 5, 8]);
});

test('excludes multiline double-quoted prose and can include it explicitly', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    lint:
      patterns:
        - { pattern: hidden, regions: [prose] }
        - { pattern: hidden, regions: [prose], includeQuoted: true, severity: error }
  `);
  writeFileSync(join(dir, 'example.feature'), outdent`
    Feature: Example
      A "quoted
      hidden value" here.
      Scenario: Example
        Given an account
  `);
  const result = run(dir, 'lint', '--config', 'cuke.yml', '--json', 'example.feature');
  assert.deepStrictEqual(JSON.parse(result.stdout).diagnostics.map(item => [item.line, item.severity]), [[3, 'error']]);
});

test('filters step tables and docstrings by effective step kind', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    lint:
      patterns:
        - { pattern: target, regions: [table, docstring], stepKinds: [then] }
  `);
  writeFileSync(join(dir, 'example.feature'), outdent`
    Feature: Example
      Scenario: Example
        Given setup
          | target |
        Then result
          | target |
        And details
          """
          target
          """
  `);
  const result = run(dir, 'lint', '--config', 'cuke.yml', '--json', 'example.feature');
  assert.deepStrictEqual(JSON.parse(result.stdout).diagnostics.map(item => item.line), [6, 9]);
});

test('reports zero-width pattern matches and rejects nested region values', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    lint:
      patterns:
        - { pattern: '(?=should)', regions: [step] }
  `);
  writeFileSync(join(dir, 'example.feature'), 'Feature: Example\n  Scenario: Example\n    Then should work\n');
  let result = run(dir, 'lint', '--config', 'cuke.yml', '--json', 'example.feature');
  assert.deepStrictEqual(JSON.parse(result.stdout).diagnostics.map(item => [item.line, item.column]), [[3, 10]]);
  writeFileSync(join(dir, 'cuke.yml'), 'lint:\n  patterns:\n    - { pattern: x, regions: [[step]] }\n');
  result = run(dir, 'lint', '--config', 'cuke.yml', '--json');
  assert.strictEqual(result.status, 1);
});
