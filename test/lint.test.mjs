import { test, assert } from 'vitest';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { workspace, run, outdent } from './fixtures.mjs';

test('lint warns about ordinary comments and permits directives', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'test.feature'), outdent`
    # language: en
    Feature: Example
      # A note
      Scenario: Example
        Given a step
        # style: column-header
        And another step
  `);
  const result = run(dir, 'lint', 'test.feature');
  assert.strictEqual(result.status, 0, result.stderr);
  assert.match(result.stderr, /test\.feature:3:3:.*\[warning, comment\]/);
  assert.strictEqual(result.stderr.trim().split('\n').length, 1);
});

test('reports unterminated quotes in prose and steps within Rules', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'test.feature'), outdent`
    Feature: Example
      A "valid
      quotation" and a contraction: don't.
      Rule: Existing rule
        Scenario: Invalid
          A "quotation
          continued without end
          Given a "broken step
          And a "valid \\"quoted\\" value"
  `);
  const result = run(dir, 'lint', '--json', 'test.feature');
  assert.strictEqual(result.status, 1);
  const diagnostics = JSON.parse(result.stdout).diagnostics;
  assert.deepEqual(diagnostics.map(({ line, column, rule }) => ({ line, column, rule })), [
    { line: 6, column: 9, rule: 'unterminated-quote' },
    { line: 8, column: 15, rule: 'unterminated-quote' },
  ]);
});

test('lint severities and comment exceptions are inherited and overridden', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'base.yml'), outdent`
    checks: [lint]
    lint:
      rules:
        comment: error
        unterminated-quote: warning
      commentExceptions: ['^# TODO:']
  `);
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    extends: base.yml
    lint:
      rules:
        empty-scenario: off
  `);
  writeFileSync(join(dir, 'test.feature'), outdent`
    Feature: Example
      # TODO: accepted
      # other comment
      Scenario: Empty
      Scenario: Quoted
        Given "unfinished
  `);
  const result = run(dir, '--config', 'cuke.yml', '--json', 'test.feature');
  assert.strictEqual(result.status, 1);
  assert.deepEqual(JSON.parse(result.stdout).diagnostics.map(({ rule, severity }) => ({ rule, severity })), [
    { rule: 'comment', severity: 'error' },
    { rule: 'unterminated-quote', severity: 'warning' },
  ]);
});

test('empty scenarios are reported under features and rules, and lint can be disabled', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'test.feature'), outdent`
    Feature: Example
      Scenario: Empty
      Rule: Rule
        Scenario: Also empty
  `);
  const result = run(dir, 'lint', '--json', 'test.feature');
  assert.strictEqual(result.status, 1);
  assert.deepEqual(JSON.parse(result.stdout).diagnostics.map(({ line, rule }) => ({ line, rule })), [
    { line: 2, rule: 'empty-scenario' }, { line: 4, rule: 'empty-scenario' },
  ]);
  assert.strictEqual(run(dir, 'format', 'test.feature').stderr.includes('empty-scenario'), false);
});

test('inline tag explanations are checked as comments', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'test.feature'), outdent`
    Feature: Example
      @skip # tracked elsewhere
      Scenario: Example
        Given a step
  `);
  const result = run(dir, 'lint', 'test.feature');
  assert.strictEqual(result.status, 0);
  assert.match(result.stderr, /test\.feature:2:9:.*\[warning, comment\]/);
});

test('quote diagnostics count Unicode characters in columns', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'test.feature'), outdent`
    Feature: Example
      Scenario: Example
        Given 🚆 "unfinished
  `);
  const result = run(dir, 'lint', '--json', 'test.feature');
  assert.strictEqual(result.status, 1);
  assert.strictEqual(JSON.parse(result.stdout).diagnostics[0].column, 13);
});

test('warns about localized keywords in parsed prose and allows configuration', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'test.feature'), outdent`
    # language: de
    Funktionalität: Beispiel
      Funktionalität: Dies ist Prosa
      Szenario: Beispiel
        Angenommen ein Schritt
  `);
  const result = run(dir, 'lint', 'test.feature');
  assert.strictEqual(result.status, 0, result.stderr);
  assert.match(result.stderr, /test\.feature:3:3:.*\[warning, keyword-in-prose\]/);
  writeFileSync(join(dir, 'cuke.yml'), 'checks: [lint]\nlint:\n  rules:\n    keyword-in-prose: off\n');
  assert.strictEqual(run(dir, '--config', 'cuke.yml', 'test.feature').stderr, '');
});

test('suggests prose when a following scenario is indented within an empty scenario', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'test.feature'), outdent`
    Feature: Example
      Scenario: Empty by accident
        Some description.
        Example: This is intended as prose
        Given a step
      Scenario: Empty on purpose
      Scenario: A sibling
        Given another step
  `);
  const result = run(dir, 'lint', 'test.feature');
  assert.strictEqual(result.status, 1);
  assert.match(result.stderr, /test\.feature:2:3:.*line 4: Example may be prose.*\[error, empty-scenario\]/);
  assert.match(result.stderr, /test\.feature:6:3: Scenario has no steps \[error, empty-scenario\]/);
});
