import { test, assert } from 'vitest';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { workspace, run, outdent } from './fixtures.mjs';

test('forbidden entries override accepted words and remain errors', () => {
  const dir = workspace();
  mkdirSync(join(dir, 'dictionary'));
  writeFileSync(join(dir, 'dictionary', 'terms.dic'), outdent`
    account
    !account
  `);
  writeFileSync(join(dir, 'sample.feature'), 'Feature: Account\n');
  const result = run(dir, '--dictionary', 'dictionary', 'sample.feature');
  assert.notStrictEqual(result.status, 0);
  assert.match(result.stderr, /sample\.feature:1:10: forbidden word: Account/);
});

test('fix adds unknown words in alphabetical position and leaves forbidden words as findings', () => {
  const dir = workspace();
  mkdirSync(join(dir, 'dictionary'));
  writeFileSync(join(dir, 'dictionary', 'en.dic'), outdent`
    # Project words
    apple
    zebra
    !account
  `);
  writeFileSync(join(dir, 'sample.feature'), outdent`
    Feature: Account
      Scenario: Transfer
        Given florple
  `);
  const result = run(dir, '--fix', '--dictionary', 'dictionary', 'sample.feature');
  assert.notStrictEqual(result.status, 0);
  assert.match(result.stderr, /forbidden word: Account/);
  assert.match(result.stdout, /florple.*dictionary\/en\.dic/);
  assert.strictEqual(readFileSync(join(dir, 'dictionary', 'en.dic'), 'utf8'), outdent`
    # Project words
    apple
    florple
    zebra
    !account
  `);
});

test('fix uses the feature language for tables and ambiguous content', () => {
  const dir = workspace();
  mkdirSync(join(dir, 'dictionary'));
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    dictionary: dictionary
    spell:
      content:
        locales: [en-US, de-DE]
  `);
  writeFileSync(join(dir, 'sample.feature'), outdent`
    Feature: Account
      Scenario: Transfer
        Given "florple"
          | wibbleton |
  `);
  const result = run(dir, '--config', 'cuke.yml', '--fix', 'sample.feature');
  assert.strictEqual(result.status, 0, result.stderr);
  assert.strictEqual(readFileSync(join(dir, 'dictionary', 'en.dic'), 'utf8'), outdent`
    florple
    wibbleton
  `);
  const check = run(dir, '--config', 'cuke.yml', 'sample.feature');
  assert.strictEqual(check.status, 0, check.stderr);
});

test('fix without a custom dictionary leaves unknown words as errors', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'sample.feature'), 'Feature: florple\n');
  const result = run(dir, '--fix', 'sample.feature');
  assert.notStrictEqual(result.status, 0);
  assert.match(result.stderr, /unknown word: florple/);
  assert.match(result.stderr, /without a custom dictionary/);
});

test('reports words still invalid when the fallback dictionary is outside the region locales', () => {
  const dir = workspace();
  mkdirSync(join(dir, 'dictionary'));
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    dictionary: dictionary
    spell:
      quotes:
        locale: de-DE
  `);
  writeFileSync(join(dir, 'sample.feature'), outdent`
    Feature: Account
      Scenario: Transfer
        Given "florple"
  `);
  const result = run(dir, '--config', 'cuke.yml', '--fix', 'sample.feature');
  assert.notStrictEqual(result.status, 0);
  assert.match(result.stderr, /unknown word: florple/);
  assert.strictEqual(readFileSync(join(dir, 'dictionary', 'en.dic'), 'utf8'), 'florple\n');
});

test('forbidden locale entries do not leak into other language regions', () => {
  const dir = workspace();
  mkdirSync(join(dir, 'dictionary'));
  writeFileSync(join(dir, 'dictionary', 'de.dic'), '!account\n');
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    dictionary: dictionary
    spell:
      quotes:
        locale: de-DE
  `);
  writeFileSync(join(dir, 'sample.feature'), outdent`
    Feature: Account
      Scenario: Transfer
        Given account "account"
  `);
  const result = run(dir, '--config', 'cuke.yml', '--fix', 'sample.feature');
  assert.notStrictEqual(result.status, 0);
  assert.match(result.stderr, /sample\.feature:3:20: forbidden word: account/);
  assert.notMatch(result.stderr, /sample\.feature:(1|3:11):/);
});

test('never adds a word forbidden by the feature language dictionary', () => {
  const dir = workspace();
  mkdirSync(join(dir, 'dictionary'));
  writeFileSync(join(dir, 'dictionary', 'en.dic'), '!florple\n');
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    dictionary: dictionary
    spell:
      quotes:
        locale: de-DE
  `);
  writeFileSync(join(dir, 'sample.feature'), outdent`
    Feature: Account
      Scenario: Transfer
        Given "florple"
  `);
  const result = run(dir, '--config', 'cuke.yml', '--fix', 'sample.feature');
  assert.notStrictEqual(result.status, 0);
  assert.match(result.stderr, /unknown word: florple/);
  assert.strictEqual(readFileSync(join(dir, 'dictionary', 'en.dic'), 'utf8'), '!florple\n');
  assert.notMatch(result.stdout, /Added florple/);
});

test('a forbidden word in another locale does not prevent fixing English text', () => {
  const dir = workspace();
  mkdirSync(join(dir, 'dictionary'));
  writeFileSync(join(dir, 'dictionary', 'de.dic'), '!florple\n');
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    dictionary: dictionary
    spell:
      quotes:
        locale: de-DE
  `);
  writeFileSync(join(dir, 'sample.feature'), outdent`
    Feature: florple
      Scenario: Transfer
        Given "Bahnsteig"
  `);
  const result = run(dir, '--config', 'cuke.yml', '--fix', 'sample.feature');
  assert.strictEqual(result.status, 0, result.stderr);
  assert.strictEqual(readFileSync(join(dir, 'dictionary', 'en.dic'), 'utf8'), 'florple\n');
});

test('fix uses each scenario specification language without leaking to later scenarios', () => {
  const dir = workspace();
  mkdirSync(join(dir, 'dictionary'));
  writeFileSync(join(dir, 'sample.feature'), outdent`
    Feature: Account
      @spell.specification=de
      Scenario: Konto
        Given florple

      Scenario: Transfer
        Given wibbleton
  `);
  const result = run(dir, 'spell', '--fix', '--dictionary', 'dictionary', 'sample.feature');
  assert.strictEqual(result.status, 0, result.stderr);
  assert.include(readFileSync(join(dir, 'dictionary', 'de.dic'), 'utf8'), 'florple');
  assert.strictEqual(readFileSync(join(dir, 'dictionary', 'en.dic'), 'utf8'), 'wibbleton\n');
});

test('locale forbidden words do not override acceptance by another selected locale', () => {
  const dir = workspace();
  mkdirSync(join(dir, 'dictionary'));
  writeFileSync(join(dir, 'dictionary', 'en-US.dic'), '!cancelled\n');
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    dictionary: dictionary
    spell:
      quotes:
        locales: [en-US, en-GB]
  `);
  writeFileSync(join(dir, 'sample.feature'), outdent`
    Feature: Account
      Scenario: Transfer
        Given "cancelled"
  `);
  const result = run(dir, '--config', 'cuke.yml', 'sample.feature');
  assert.strictEqual(result.status, 0, result.stderr);
});

test('shared forbidden words override acceptance in mixed locales', () => {
  const dir = workspace();
  mkdirSync(join(dir, 'dictionary'));
  writeFileSync(join(dir, 'dictionary', 'terms.dic'), '!cancelled\n');
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    dictionary: dictionary
    spell:
      quotes:
        locales: [en-US, en-GB]
  `);
  writeFileSync(join(dir, 'sample.feature'), 'Feature: Account\n  Scenario: Transfer\n    Given "cancelled"\n');
  const result = run(dir, '--config', 'cuke.yml', 'sample.feature');
  assert.notStrictEqual(result.status, 0);
  assert.match(result.stderr, /forbidden word: cancelled/);
});
