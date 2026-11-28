import { test, assert } from 'vitest';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { workspace, run, outdent } from './fixtures.mjs';

test('lint warns about invalid spelling tags without flagging unrelated tags', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'tags.feature'), outdent`
    @spell.quotse=de @team @spell.content=de
    Feature: Tags
      Scenario: Example
        Given an account
  `);
  const result = run(dir, 'lint', '--json', 'tags.feature');
  assert.strictEqual(result.status, 0);
  const findings = JSON.parse(result.stdout).diagnostics;
  assert.strictEqual(findings.length, 1);
  assert.include(findings[0], { rule: 'spelling-option', severity: 'warning', line: 1, column: 1 });
});

test('configurable tag checks find duplicates, inherited, restricted and obsolete tags in Rules', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    lint:
      rules:
        duplicate-tag: error
        superfluous-tag: warning
        restricted-tag: error
        obsolete-tag: warning
      restrictedTags: ['@blocked']
      obsoleteTags: ['@old']
  `);
  writeFileSync(join(dir, 'tags.feature'), outdent`
    @shared
    Feature: Tags
      Rule: A rule
        @shared @blocked @old @old
        Scenario: Example
          Given an account
  `);
  const result = run(dir, 'lint', '--config', 'cuke.yml', '--json', 'tags.feature');
  const findings = JSON.parse(result.stdout).diagnostics;
  assert.strictEqual(result.status, 1);
  assert.deepStrictEqual(findings.map(item => item.rule).sort(), ['duplicate-tag', 'obsolete-tag', 'obsolete-tag', 'restricted-tag', 'superfluous-tag']);
  assert.isTrue(findings.every(item => item.line === 4));
});

test('shared validation reports invalid spelling tags only once when both checks run', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'tags.feature'), outdent`
    @spell.tables=invalid @spellchecker-ignore=tables @spell.quotes=de @other
    Feature: Tags
      Scenario: Example
        Given an account
  `);
  const combined = run(dir, 'lint', 'spell', '--json', 'tags.feature');
  const findings = JSON.parse(combined.stdout).diagnostics.filter(item => item.rule === 'spelling-option');
  assert.strictEqual(findings.length, 1);
  assert.include(findings[0], { severity: 'error', category: 'spell', line: 1, column: 1 });
});

test('homogeneous tags identify tags common to all sibling scenarios', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    lint:
      rules:
        homogeneous-tag: warning
  `);
  writeFileSync(join(dir, 'tags.feature'), outdent`
    Feature: Tags
      Rule: Group
        @common
        Scenario: One
          Given an account
        @common
        Scenario: Two
          Given an account
  `);
  const result = run(dir, 'lint', '--config', 'cuke.yml', '--json', 'tags.feature');
  const findings = JSON.parse(result.stdout).diagnostics;
  assert.strictEqual(result.status, 0);
  assert.deepStrictEqual(findings.map(item => [item.rule, item.line, item.severity]), [['homogeneous-tag', 3, 'warning']]);
});

test('preserves unrelated spell-prefixed tags and validates even when spelling setup fails', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'tags.feature'), outdent`
    @spell-check @spell.checks=oops
    Feature: Tags
      Scenario: Example
        Given an account
  `);
  const result = run(dir, 'lint', 'spell', '--dictionary', 'missing', '--json', 'tags.feature');
  const findings = JSON.parse(result.stdout).diagnostics.filter(item => item.rule === 'spelling-option');
  assert.strictEqual(findings.length, 1);
  assert.strictEqual(findings[0].column, 14);
});
