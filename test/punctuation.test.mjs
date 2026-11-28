import { test, assert } from 'vitest';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { workspace, run, outdent } from './fixtures.mjs';

test('reports trailing periods in steps inside Rules at the period', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    lint:
      rules:
        step-period: warning
  `);
  writeFileSync(join(dir, 'example.feature'), outdent`
    Feature: Eating cucumbers
      Rule: Eating
        Scenario: Eat
          Given there are cucumbers.
          Then they are eaten
  `);
  const result = run(dir, 'lint', '--config', 'cuke.yml', '--json', 'example.feature');
  assert.strictEqual(result.status, 0);
  assert.deepStrictEqual(JSON.parse(result.stdout).diagnostics.map(({ rule, line, column, severity }) => ({ rule, line, column, severity })), [{ rule: 'step-period', line: 4, column: 32, severity: 'warning' }]);
});

test('reports configured quotation pairs with the expected style in a Rule', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    lint:
      rules:
        quotation-style: error
      quotation:
        disallowed:
          - { start: '“', end: '”' }
        expected: { start: '«', end: '»' }
  `);
  writeFileSync(join(dir, 'example.feature'), outdent`
    Feature: Eating cucumbers
      Rule: Eating
        Scenario: Eat
          Given “fresh” cucumbers
  `);
  const result = run(dir, 'lint', '--config', 'cuke.yml', 'example.feature');
  assert.strictEqual(result.status, 1);
  assert.match(result.stderr, /example\.feature:4:13:.*«fresh».*\[error, quotation-style\]/);
});

test('checks titles, prose, steps, tables, Examples and docstrings but ignores tags and comments', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    lint:
      rules:
        quotation-style: warning
        comment: off
      quotation:
        disallowed: [{ start: '“', end: '”' }]
  `);
  writeFileSync(join(dir, 'example.feature'), outdent`
    @“tag”
    Feature: “Cucumbers”
      “Description”
      # “comment”
      Scenario Outline: “Eating”
        Given “fresh” cucumbers
          | “header” |
          | “value”  |
        Then note
          """
          “content”
          """
        Examples: “Cases”
          | “example” |
          | “row”     |
  `);
  const result = run(dir, 'lint', '--config', 'cuke.yml', '--json', 'example.feature');
  assert.strictEqual(result.status, 0, result.stderr);
  const findings = JSON.parse(result.stdout).diagnostics.filter(item => item.rule === 'quotation-style');
  assert.deepStrictEqual(findings.map(item => item.line).sort((a, b) => a - b), [2, 3, 5, 6, 7, 8, 11, 13, 14, 15]);
});

test('accepts unpaired and escaped marks and reports unterminated double quotes separately', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    lint:
      rules:
        quotation-style: error
      quotation:
        disallowed: [{ start: '“', end: '”' }]
  `);
  writeFileSync(join(dir, 'example.feature'), 'Feature: Example\n  Scenario: Example\n    Given “unpaired and "unfinished\n');
  const result = run(dir, 'lint', '--config', 'cuke.yml', '--json', 'example.feature');
  assert.deepStrictEqual(JSON.parse(result.stdout).diagnostics.map(item => item.rule), ['unterminated-quote']);
});

test('does not reuse shared quotation marks or inspect empty docstring delimiters', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    lint:
      rules:
        quotation-style: warning
      quotation:
        disallowed:
          - { start: '„', end: '“' }
          - { start: '“', end: '”' }
          - { start: '"', end: '"' }
  `);
  writeFileSync(join(dir, 'example.feature'), outdent`
    Feature: Example
      Scenario: Eating
        Given „Hallo“ and “world”
        Then the message is
          """
          """
  `);
  const result = run(dir, 'lint', '--config', 'cuke.yml', 'example.feature');
  assert.strictEqual(result.status, 0);
  assert.match(result.stderr, /"Hallo"/);
  assert.match(result.stderr, /"world"/);
  assert.notMatch(result.stderr, / and /);
  assert.strictEqual(result.stderr.trim().split('\n').length, 2);
});
