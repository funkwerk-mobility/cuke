import { test, assert } from 'vitest';
import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdirSync, readFileSync, chmodSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { workspace, run, runCommand, outdent } from './fixtures.mjs';

test('check accepts a valid feature silently', () => {
  const dir = workspace();
  const file = join(dir, 'valid.feature');
  writeFileSync(file, outdent`
    Feature: A valid feature
      Scenario: A scenario
        Given a step
  `);
  const result = run(dir, file);
  assert.strictEqual(result.status, 0);
  assert.strictEqual(result.stdout, '');
  assert.strictEqual(result.stderr, '');
});

test('check discovers nested features once and reports all parse errors', () => {
  const dir = workspace();
  const nested = join(dir, 'nested');
  mkdirSync(nested);
  const first = join(dir, 'first.feature');
  const second = join(nested, 'second.feature');
  writeFileSync(first, outdent`
    Feature: Bad
      Scenario: Bad
        Given one
          | a | b |
          | x |
  `);
  writeFileSync(second, outdent`
    Feature: Bad
      Scenario: Bad
        Given one
          | a | b |
          | x |
  `);
  writeFileSync(join(nested, 'ignored.txt'), 'not a feature');
  const result = run(dir, dir, first);
  assert.notStrictEqual(result.status, 0);
  assert.strictEqual(result.stdout, '');
  assert.ok(result.stderr.includes(`${first}:5:7:`));
  assert.ok(result.stderr.includes(`${second}:5:7:`));
  assert.strictEqual(result.stderr.split(first).length - 1, 1);
});

test('check with no inputs succeeds silently', () => {
  const result = run(process.cwd());
  assert.strictEqual(result.status, 0);
  assert.strictEqual(result.stdout, '');
  assert.strictEqual(result.stderr, '');
});

test('missing inputs fail without preventing other files from being checked', () => {
  const dir = workspace();
  const bad = join(dir, 'bad.feature');
  const missing = join(dir, 'missing.feature');
  writeFileSync(bad, outdent`
    # language: unknown
    Feature: Bad
  `);
  const result = run(dir, missing, bad);
  assert.notStrictEqual(result.status, 0);
  assert.ok(result.stderr.includes(missing));
  assert.ok(result.stderr.includes(`${bad}:1:1:`));
});

test('verbose output shows each check when it starts and avoids duplicate files', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'valid.feature'), outdent`
    Feature: Account
      Scenario: Transfer
        Given an account
  `);
  const result = run(dir, '--verbose', 'spell', '.', 'valid.feature');
  assert.strictEqual(result.status, 0, result.stderr);
  assert.strictEqual(result.stdout, outdent`
    Parsing: valid.feature
    Checking spelling: valid.feature
  `);
  assert.strictEqual(result.stderr, '');
});

test('verbose reports parsing but not spelling if parsing fails', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'bad.feature'), outdent`
    # language: unknown
    Feature: Bad
  `);
  const result = run(dir, '--verbose', 'spell', 'bad.feature');
  assert.notStrictEqual(result.status, 0);
  assert.strictEqual(result.stdout, 'Parsing: bad.feature\n');
  assert.match(result.stderr, /bad\.feature:1:1:/);
});

test('tool commands and check selectors choose checks without changing files', () => {
  const dir = workspace();
  const file = join(dir, 'sample.feature');
  writeFileSync(join(dir, 'cuke.yml'), 'checks: []\n');
  writeFileSync(file, 'Feature: Account\n  Scenario: Empty\n');
  const lint = runCommand(dir, 'lint', '--config', 'cuke.yml', 'sample.feature');
  assert.match(lint.stderr, /empty-scenario/);
  const combined = run(dir, 'lint', 'format', '--config', 'cuke.yml', 'sample.feature');
  assert.match(combined.stderr, /empty-scenario/);
  assert.match(combined.stderr, /\[error, format\]/);
  assert.strictEqual(readFileSync(file, 'utf8'), 'Feature: Account\n  Scenario: Empty\n');
});

test('double dash disambiguates a directory named like a check', () => {
  const dir = workspace();
  mkdirSync(join(dir, 'lint'));
  writeFileSync(join(dir, 'lint', 'sample.feature'), 'Feature: Example\n  Scenario: Empty\n');
  const result = run(dir, 'lint', '--', 'lint');
  assert.match(result.stderr, /lint\/sample\.feature:2:3:.*empty-scenario/);
});

test('spell command selects spelling regardless of configured checks', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), 'checks: []\n');
  writeFileSync(join(dir, 'sample.feature'), 'Feature: Example\n  Scenario: Example\n    Given acount\n');
  const result = runCommand(dir, 'spell', '--config', 'cuke.yml', 'sample.feature');
  assert.strictEqual(result.status, 1);
  assert.match(result.stderr, /unknown word: acount/);
});

test('help lists the commands and removed --only is rejected', () => {
  const dir = workspace();
  const help = runCommand(dir, '--help');
  assert.match(help.stdout, /cuke check \[format\|lint\|spell \.\.\.\]/);
  assert.match(help.stdout, /Without check names, the configured checks run/);
  assert.match(help.stdout, /\bspell\b/);
  assert.match(help.stdout, /\blint\b/);
  assert.notMatch(help.stdout, /--only/);
  const removed = run(dir, '--only', 'spell');
  assert.strictEqual(removed.status, 1);
  assert.match(removed.stderr, /Unknown option: --only/);
});


test('checks remaining categories when a formatting fix cannot be written', () => {
  const dir = workspace();
  const file = join(dir, 'sample.feature');
  writeFileSync(file, 'Feature: Example\n  Scenario: Empty\n');
  chmodSync(file, 0o444);
  try {
    const result = run(dir, 'format', 'lint', '--fix', '--json', 'sample.feature');
    const findings = JSON.parse(result.stdout).diagnostics;
    assert.strictEqual(result.status, 1);
    assert.ok(findings.some(item => item.rule === 'input-error'));
    assert.ok(findings.some(item => item.rule === 'empty-scenario'));
  } finally {
    chmodSync(file, 0o644);
  }
});

test('combined fixes report changes and remaining findings against formatted files', () => {
  const dir = workspace();
  mkdirSync(join(dir, 'dictionary'));
  writeFileSync(join(dir, 'dictionary', 'terms.dic'), '!account\n');
  writeFileSync(join(dir, 'cuke.yml'), outdent`
    checks: [format, lint, spell]
    dictionary: dictionary
    lint:
      rules: { step-period: error }
  `);
  writeFileSync(join(dir, 'sample.feature'), outdent`
    Feature: Account
      Scenario: Transfer
        Given a florple account.
  `);
  const fixed = run(dir, '--config', 'cuke.yml', '--fix', '--json', 'sample.feature');
  assert.strictEqual(fixed.status, 1, fixed.stderr);
  const result = JSON.parse(fixed.stdout);
  assert.ok(result.fixes.some(fix => fix.includes('Formatted: sample.feature')));
  assert.ok(result.fixes.some(fix => fix.includes('Added florple')));
  assert.deepEqual(result.diagnostics.map(({ rule }) => rule), ['step-period', 'forbidden-word', 'forbidden-word']);
  assert.match(readFileSync(join(dir, 'dictionary', 'en.dic'), 'utf8'), /florple/);
  assert.match(readFileSync(join(dir, 'sample.feature'), 'utf8'), /Feature: Account\n\n  Scenario:/);
  const after = run(dir, '--config', 'cuke.yml', '--json', 'sample.feature');
  assert.deepEqual(JSON.parse(after.stdout).diagnostics, result.diagnostics);
});

test('a selected subset does not access an unavailable spelling dictionary', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'cuke.yml'), 'checks: [format, lint, spell]\ndictionary: missing\n');
  writeFileSync(join(dir, 'sample.feature'), 'Feature: Example\n  Scenario: Empty\n');
  const result = run(dir, 'lint', '--config', 'cuke.yml', '--json', 'sample.feature');
  assert.strictEqual(result.status, 1);
  assert.deepEqual(JSON.parse(result.stdout).diagnostics.map(item => item.rule), ['empty-scenario']);
});


test('combined checks and fixes work with network connections disabled', () => {
  const dir = workspace();
  mkdirSync(join(dir, 'dictionary'));
  writeFileSync(join(dir, 'offline.mjs'), outdent`
    import net from 'node:net';
    import dns from 'node:dns';
    net.Socket.prototype.connect = function () { throw new Error('Network disabled'); };
    dns.lookup = function () { throw new Error('Network disabled'); };
  `);
  writeFileSync(join(dir, 'cuke.yml'), 'checks: [format, lint, spell]\ndictionary: dictionary\n');
  writeFileSync(join(dir, 'sample.feature'), outdent`
    Feature: Example
      Scenario: Example
        Given a florple
  `);
  const result = spawnSync(process.execPath, ['--import', join(dir, 'offline.mjs'), resolve('dist/cli.js'), 'check', '--config', 'cuke.yml', '--fix', '--json', 'sample.feature'], {
    cwd: dir, encoding: 'utf8', env: { ...process.env, HOME: dir, XDG_CONFIG_HOME: join(dir, 'settings') },
  });
  assert.strictEqual(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.deepEqual(report.diagnostics, []);
  assert.ok(report.fixes.some(fix => fix.includes('Formatted: sample.feature')));
  assert.ok(report.fixes.some(fix => fix.includes('Added florple')));
});

test('reports a missing dictionary once while continuing other selected checks', () => {
  const dir = workspace();
  writeFileSync(join(dir, 'first.feature'), 'Feature: Example\n  Scenario: Empty\n');
  writeFileSync(join(dir, 'second.feature'), 'Feature: Example\n  Scenario: Empty\n');
  const result = run(dir, 'lint', 'spell', '--dictionary', 'missing', '--json', 'first.feature', 'second.feature');
  assert.strictEqual(result.status, 1);
  const diagnostics = JSON.parse(result.stdout).diagnostics;
  const dictionaryErrors = diagnostics.filter(item => item.rule === 'dictionary-read');
  assert.strictEqual(dictionaryErrors.length, 1);
  assert.strictEqual(dictionaryErrors[0].path, 'missing');
  assert.strictEqual(dictionaryErrors[0].systemCode, 'ENOENT');
  assert.strictEqual(diagnostics.filter(item => item.rule === 'empty-scenario').length, 2);
  assert.strictEqual(diagnostics.filter(item => item.rule === 'input-error').length, 0);
});
