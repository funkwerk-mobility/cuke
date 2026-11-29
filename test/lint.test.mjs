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

test('reports a Given after a Then when step flow checking is enabled', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), 'checks: [lint]\nlint:\n  rules:\n    step-flow: error\n');
  writeFileSync(join(dir, 'test.feature'), outdent`
    Feature: Example
      Scenario: Out of order
        Then a result
        Given a setup
  `);
  const result = run(dir, '--config', 'cuke.yml', '--json', 'test.feature');
  assert.strictEqual(result.status, 1);
  assert.deepEqual(JSON.parse(result.stdout).diagnostics.map(({ line, rule }) => ({ line, rule })), [
    { line: 4, rule: 'step-flow' },
  ]);
});

test('checks localized scenario flow and Backgrounds inside Rules', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    checks: [lint]
    lint:
      rules:
        initial-conjunction: error
        missing-when: warning
        missing-then: warning
        single-when: error
        background-given: error
  `);
  writeFileSync(join(dir, 'test.feature'), outdent`
    # language: de
    Funktionalität: Beispiel
      Regel: Bestehende Regel
        Grundlage: Einrichtung
          Angenommen Ausgangslage
          Wenn eine Aktion
          Und eine andere Aktion
        Szenario: Fehler
          Und Anfang
          Wenn Aktion
          Und weitere Aktion
        Szenario: Gültig
          Angenommen Ausgangslage
          Wenn Aktion
          Dann Ergebnis
          Und weiteres Ergebnis
  `);
  const result = run(dir, '--config', 'cuke.yml', '--json', 'test.feature');
  assert.strictEqual(result.status, 1);
  const findings = JSON.parse(result.stdout).diagnostics.map(({ line, rule, severity }) => ({ line, rule, severity }));
  assert.deepEqual(findings, [
    { line: 6, rule: 'background-given', severity: 'error' },
    { line: 7, rule: 'background-given', severity: 'error' },
    { line: 9, rule: 'initial-conjunction', severity: 'error' },
    { line: 11, rule: 'single-when', severity: 'error' },
    { line: 9, rule: 'missing-then', severity: 'warning' },
  ]);
});

test('detects shared Given prefixes and inherited Backgrounds without confusing step arguments', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), 'checks: [lint]\nlint:\n  rules:\n    use-background: warning\n');
  writeFileSync(join(dir, 'test.feature'), outdent`
    Feature: Shared setup
      Background:
        Given a station
      Rule: Existing rule
        Scenario: First
          Given a station
          And a train
            | name | alpha |
          When it leaves
          Then it is gone
        Scenario: Second
          Given a station
          And a train
            | name | beta |
          When it leaves
          Then it is gone
  `);
  const result = run(dir, '--config', 'cuke.yml', '--json', 'test.feature');
  assert.strictEqual(result.status, 0);
  const findings = JSON.parse(result.stdout).diagnostics.map(({ line, rule }) => ({ line, rule }));
  assert.deepEqual(findings, [
    { line: 6, rule: 'use-background' },
    { line: 12, rule: 'use-background' },
  ]);
});

test('requires localized conjunctions and ignores variable Given chains', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), 'checks: [lint]\nlint:\n  rules:\n    use-conjunction: error\n    use-background: error\n');
  writeFileSync(join(dir, 'test.feature'), outdent`
    # language: de
    Funktionalität: Beispiel
      Szenariogrundriss: Erste
        Angenommen Zug <name>
        Angenommen ein Bahnhof
        Wenn der Zug fährt
        Dann ist er weg
        Beispiele:
          | name |
          | A    |
      Szenariogrundriss: Zweite
        Angenommen Zug <name>
        Und ein Bahnhof
        Wenn der Zug fährt
        Dann ist er weg
        Beispiele:
          | name |
          | B    |
  `);
  const result = run(dir, '--config', 'cuke.yml', '--json', 'test.feature');
  assert.strictEqual(result.status, 1);
  assert.deepEqual(JSON.parse(result.stdout).diagnostics.map(({ line, rule }) => ({ line, rule })), [
    { line: 5, rule: 'use-conjunction' },
  ]);
});

test('reports unnamed Examples blocks without table rows', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    checks: [lint]
    lint:
      rules:
        examples-name: error
        examples-table: error
  `);
  writeFileSync(join(dir, 'test.feature'), outdent`
    Feature: Example
      Scenario Outline: Example
        Given a <value>
        Examples:
          | value |
        Examples: Missing header
  `);
  const result = run(dir, '--config', 'cuke.yml', '--json', 'test.feature');
  assert.strictEqual(result.status, 1);
  assert.deepEqual(JSON.parse(result.stdout).diagnostics.map(({ line, rule }) => ({ line, rule })), [
    { line: 4, rule: 'examples-name' },
    { line: 4, rule: 'examples-table' },
    { line: 6, rule: 'examples-table' },
  ]);
});

test('checks localized outlines in Rules with multiple Examples and unused columns', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    checks: [lint]
    lint:
      minimumExampleRows: 3
      rules:
        outline-examples: error
        minimum-examples: warning
        unused-example-variable: error
  `);
  writeFileSync(join(dir, 'test.feature'), outdent`
    # language: de
    Funktionalität: Beispiel
      Regel: Bestehende Regel
        Szenariogrundriss: Zug <name>
          Angenommen ein Zug
          Und die Daten
            | name | <data> |
          Beispiele: Erste
            | name | data | unused |
            | A    | foo  | x      |
          Beispiele: Zweite
            | name | data |
            | B    | bar  |
        Szenariogrundriss: Ohne Beispiele
          Angenommen ein Zug
  `);
  const result = run(dir, '--config', 'cuke.yml', '--json', 'test.feature');
  assert.strictEqual(result.status, 1);
  assert.deepEqual(JSON.parse(result.stdout).diagnostics.map(({ line, rule, severity }) => ({ line, rule, severity })), [
    { line: 4, rule: 'minimum-examples', severity: 'warning' },
    { line: 9, rule: 'unused-example-variable', severity: 'error' },
    { line: 14, rule: 'outline-examples', severity: 'error' },
    { line: 14, rule: 'minimum-examples', severity: 'warning' },
  ]);
});

test('accepts valid multiple Examples and honors inherited minimum overrides', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'base.yml'), outdent`
    checks: [lint]
    lint:
      minimumExampleRows: 5
      rules:
        outline-examples: error
        examples-name: error
        examples-table: error
        minimum-examples: error
        unused-example-variable: error
  `);
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    extends: base.yml
    lint:
      minimumExampleRows: 2
  `);
  writeFileSync(join(dir, 'test.feature'), outdent`
    Feature: Example
      Scenario Outline: A <name>
        Given a train
        """
        <description>
        """
        Examples: First
          | name | description |
          | A    | red         |
        Examples: Second
          | name | description |
          | B    | blue        |
  `);
  const result = run(dir, '--config', 'cuke.yml', '--json', 'test.feature');
  assert.strictEqual(result.status, 0);
  assert.deepEqual(JSON.parse(result.stdout).diagnostics, []);
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    extends: base.yml
    lint:
      minimumExampleRows: 0
  `);
  const invalid = run(dir, '--config', 'cuke.yml', 'test.feature');
  assert.strictEqual(invalid.status, 1);
  assert.match(invalid.stderr, /minimumExampleRows must be a positive integer/);
});

test('checks feature and scenario names including scenarios inside Rules', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    lint:
      rules:
        feature-name: error
        scenario-name: error
        feature-description: warning
        duplicate-scenario-name: error
  `);
  writeFileSync(join(dir, 'test.feature'), outdent`
    Feature:
      Scenario:
        Given a step
      Rule: A rule
        Scenario: Repeated
          Given a step
        Scenario: Repeated
          Given a step
  `);
  const result = run(dir, 'lint', '--config', 'cuke.yml', '--json', 'test.feature');
  assert.strictEqual(result.status, 1, result.stderr);
  const diagnostics = JSON.parse(result.stdout).diagnostics;
  assert.deepEqual(diagnostics.map(({ line, rule }) => ({ line, rule })), [
    { line: 1, rule: 'feature-name' },
    { line: 1, rule: 'feature-description' },
    { line: 2, rule: 'scenario-name' },
    { line: 7, rule: 'duplicate-scenario-name' },
  ]);
});

test('checks configured capitalization and normalized feature filenames', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    lint:
      nameCapitalization: upper
      filenameNormalization: kebab-case
      rules:
        name-capitalization: warning
        feature-filename: error
  `);
  writeFileSync(join(dir, 'test.feature'), outdent`
    Feature: wrong title
      Scenario: no
        Given a step
      Rule: A rule
        Scenario: Name much too long
          Given a step
  `);
  const result = run(dir, 'lint', '--config', 'cuke.yml', '--json', 'test.feature');
  assert.strictEqual(result.status, 1, result.stderr);
  const diagnostics = JSON.parse(result.stdout).diagnostics;
  assert.deepEqual(diagnostics.map(({ line, rule }) => ({ line, rule })), [
    { line: 1, rule: 'name-capitalization' },
    { line: 1, rule: 'feature-filename' },
    { line: 2, rule: 'name-capitalization' },
  ]);
});

test('accepts valid names using inherited and overridden conventions', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'base.yml'), outdent`
    lint:
      nameCapitalization: lower
      filenameNormalization: exact
      rules:
        feature-name: error
        scenario-name: error
        feature-description: error
        duplicate-scenario-name: error
        name-capitalization: error
        feature-filename: error
        examples-name: error
  `);
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    extends: base.yml
    lint:
      filenameNormalization: snake_case
  `);
  writeFileSync(join(dir, 'eating_cucumbers.feature'), outdent`
    Feature: eating cucumbers
      A description.
      Rule: Existing rule
        Scenario: eating some
          Given a step
        Scenario Outline: eating more
          Given <amount> cucumbers
          Examples: amounts
            | amount |
            | 12     |
  `);
  const result = run(dir, 'lint', '--config', 'cuke.yml', '--json', 'eating_cucumbers.feature');
  assert.strictEqual(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).diagnostics, []);
});

test('reports structural issues in features and nested Rules', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    lint:
      maxScenarioSteps: 2
      maxBackgroundSteps: 1
      rules:
        empty-feature: error
        empty-background: warning
        background-only-scenario: error
        scenario-size: error
  `);
  writeFileSync(join(dir, 'empty.feature'), '');
  writeFileSync(join(dir, 'no-scenarios.feature'), 'Feature: Empty\n');
  writeFileSync(join(dir, 'nested.feature'), outdent`
    Feature: Example
      Background:
        Given a setup
        And another setup
      Rule: Group
        Background:
        Scenario: Empty
        Scenario: Long
          Given one
          When two
          Then three
      Rule: Other
        Background:
          Given a setup
        Scenario: Only one
          Given a step
  `);
  const result = run(dir, 'lint', '--config', 'cuke.yml', '--json', 'empty.feature', 'no-scenarios.feature', 'nested.feature');
  assert.strictEqual(result.status, 1, result.stderr);
  const findings = JSON.parse(result.stdout).diagnostics.map(({ path, line, rule }) => ({ path, line, rule }));
  const sizes = JSON.parse(result.stdout).diagnostics.filter(item => item.rule === 'scenario-size');
  assert.deepEqual(sizes.map(({ subject, count, limit }) => ({ subject, count, limit })), [
    { subject: 'background', count: 2, limit: 1 }, { subject: 'scenario', count: 3, limit: 2 },
  ]);
  assert.deepEqual(findings, [
    { path: 'empty.feature', line: 1, rule: 'empty-feature' },
    { path: 'no-scenarios.feature', line: 1, rule: 'empty-feature' },
    { path: 'nested.feature', line: 2, rule: 'scenario-size' },
    { path: 'nested.feature', line: 6, rule: 'empty-background' },
    { path: 'nested.feature', line: 7, rule: 'empty-scenario' },
    { path: 'nested.feature', line: 8, rule: 'scenario-size' },
    { path: 'nested.feature', line: 13, rule: 'background-only-scenario' },
  ]);
});

test('structural limits are inherited, configurable, and accept boundary values', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'base.yml'), outdent`
    lint:
      maxScenarioSteps: 1
      maxBackgroundSteps: 1
      rules:
        empty-feature: error
        empty-background: error
        background-only-scenario: error
        scenario-size: error
  `);
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    extends: base.yml
    lint:
      maxScenarioSteps: 2
  `);
  writeFileSync(join(dir, 'test.feature'), outdent`
    Feature: Example
      Background:
        Given setup
      Rule: One
        Scenario: First
          When something happens
          Then a result
        Scenario: Second
          Given a step
  `);
  const result = run(dir, 'lint', '--config', 'cuke.yml', '--json', 'test.feature');
  assert.strictEqual(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).diagnostics, []);
  writeFileSync(join(dir, 'cuke.yml'), 'lint:\n  maxScenarioSteps: 0\n');
  assert.match(run(dir, 'lint', '--config', 'cuke.yml', 'test.feature').stderr, /maxScenarioSteps must be a positive integer/);
});

test('tag conventions check forms, values and dependencies at each scope', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    checks: [lint]
    lint:
      rules:
        tag-form: error
        tag-dependency: warning
      tagConventions:
        - tag: '@skip'
          equals: prohibited
          parentheses: required
          value: '^BUG-[0-9]+$'
          requires: '^@tracked(=|$)'
  `);
  writeFileSync(join(dir, 'test.feature'), outdent`
    @tracked=yes
    Feature: Example
      @skip=BUG-42
      Scenario: Wrong form
        Given a step
      @skip(BUG-7)
      Scenario: Inherited dependency
        Given a step
  `);
  const result = run(dir, 'lint', '--config', 'cuke.yml', '--json', 'test.feature');
  assert.strictEqual(result.status, 1, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).diagnostics.map(({ line, rule, severity }) => ({ line, rule, severity })), [
    { line: 3, rule: 'tag-form', severity: 'error' },
  ]);
});

test('tag conventions report missing companions and invalid values across scopes', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    lint:
      rules: { tag-form: warning, tag-dependency: error }
      tagConventions:
        - tag: '@case'
          equals: required
          parentheses: prohibited
          value: '^[0-9]+$'
          requires: '^@tracked$'
  `);
  writeFileSync(join(dir, 'test.feature'), outdent`
    Feature: Example
      Rule: A rule
        @case(bad)
        Scenario Outline: Example
          Given <number> cucumbers
          @case=12
          Examples:
            | number |
            | 1      |
  `);
  const result = run(dir, 'lint', '--config', 'cuke.yml', '--json', 'test.feature');
  assert.strictEqual(result.status, 1);
  const findings = JSON.parse(result.stdout).diagnostics;
  assert.deepEqual(findings.map(({ line, rule, severity }) => ({ line, rule, severity })), [
    { line: 3, rule: 'tag-form', severity: 'warning' },
    { line: 3, rule: 'tag-dependency', severity: 'error' },
    { line: 6, rule: 'tag-dependency', severity: 'error' },
  ]);
  assert.strictEqual(findings[0].tag, '@case(bad)');
  assert.match(findings[0].expected, /equals required/);
  assert.strictEqual(findings[1].expected, '^@tracked$');
});

test('invalid tag conventions are configuration errors', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    lint:
      tagConventions:
        - tag: '@skip'
          requires: '['
  `);
  const result = run(dir, 'lint', '--config', 'cuke.yml', '--json');
  assert.strictEqual(result.status, 1);
  assert.strictEqual(JSON.parse(result.stdout).diagnostics[0].rule, 'configuration-error');
});

test('required tag forms need values and a tag cannot satisfy its own dependency', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    lint:
      rules: { tag-form: error, tag-dependency: error }
      tagConventions:
        - tag: '@skip'
          equals: required
          requires: '^@skip'
        - tag: '@reason'
          parentheses: required
  `);
  writeFileSync(join(dir, 'test.feature'), outdent`
    @skip= @reason()
    Feature: Example
      Scenario: Example
        Given a step
  `);
  const result = run(dir, 'lint', '--config', 'cuke.yml', '--json', 'test.feature');
  assert.strictEqual(result.status, 1);
  assert.deepEqual(JSON.parse(result.stdout).diagnostics.map(({ rule, tag }) => ({ rule, tag })), [
    { rule: 'tag-form', tag: '@skip=' },
    { rule: 'tag-dependency', tag: '@skip=' },
    { rule: 'tag-form', tag: '@reason()' },
  ]);
});
