import { After, Before, Given, Then, When, setDefaultTimeout } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { parse, stringify } from 'yaml';
import { lintRules } from '../../dist/lint.js';

const cli = resolve('dist/cli.js');
setDefaultTimeout(15_000);

Before(function () {
  this.dir = mkdtempSync(join(tmpdir(), 'cuke-showcase-'));
  this.feature = join(this.dir, 'example.feature');
  writeFileSync(join(this.dir, 'cuke.yml'), 'checks: [spell, format]\n');
});

After(function () {
  rmSync(this.dir, { recursive: true, force: true });
});

function cuke(world, ...args) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: world.dir,
    encoding: 'utf8',
    env: { ...process.env, HOME: world.dir, XDG_CONFIG_HOME: join(world.dir, 'settings') },
  });
}

Given('a feature file containing:', function (content) {
  writeFileSync(this.feature, `${content}\n`);
});

Given('a feature file named {string} containing:', function (name, content) {
  this.feature = join(this.dir, name);
  writeFileSync(this.feature, `${content}\n`);
});

Given('a custom dictionary containing:', function (content) {
  mkdirSync(join(this.dir, 'dictionary'));
  writeFileSync(join(this.dir, 'dictionary', 'terms.dic'), `${content}\n`);
});

When('I check its spelling with Cuke', function () {
  this.result = cuke(this, 'check', '--config', 'cuke.yml', '--dictionary', 'dictionary', 'spell', '--json', 'example.feature');
});

When('I format it with Cuke', function () {
  this.result = cuke(this, 'format', '--config', 'cuke.yml', 'example.feature');
});

Then('the check fails', function () {
  assert.notEqual(this.result.status, 0);
});

Then('the command succeeds', function () {
  assert.equal(this.result.status, 0, this.result.stderr);
});

Then('the following spelling diagnostics are reported:', function (table) {
  const { diagnostics } = JSON.parse(this.result.stdout);
  assert.deepEqual(diagnostics.map(({ rule, word }) => ({ rule, word })), table.hashes());
});

Then('the feature file contains:', function (content) {
  assert.equal(readFileSync(this.feature, 'utf8'), `${content}\n`);
});

Then('the feature file passes the formatting check', function () {
  const result = cuke(this, 'check', '--config', 'cuke.yml', 'format', 'example.feature');
  assert.equal(result.status, 0, result.stderr);
});

When('I lint it with Cuke', function () {
  this.result = cuke(this, 'lint', '--config', 'cuke.yml', '--json', basename(this.feature));
});

Given('the lint rule {string} is set to {string}', function (rule, severity) {
  assert.ok(Object.hasOwn(lintRules, rule), `Unknown lint rule: ${rule}`);
  assert.ok(['warning', 'error'].includes(severity));
  const rules = Object.fromEntries(Object.keys(lintRules).map(name => [name, 'off']));
  rules[rule] = severity;
  writeFileSync(join(this.dir, 'cuke.yml'), stringify({ checks: ['lint'], lint: { rules } }));
});

Given('the lint setting {string} contains {string}', function (setting, value) {
  assert.ok(['restrictedTags', 'obsoleteTags'].includes(setting));
  const file = join(this.dir, 'cuke.yml');
  const config = parse(readFileSync(file, 'utf8'));
  config.lint[setting] = [value];
  writeFileSync(file, stringify(config));
});

Given('curly double quotation marks are disallowed', function () {
  const file = join(this.dir, 'cuke.yml');
  const config = parse(readFileSync(file, 'utf8'));
  config.lint.quotation = { disallowed: [{ start: '“', end: '”' }] };
  writeFileSync(file, stringify(config));
});

Given('the word {string} is restricted in Then steps', function (word) {
  const file = join(this.dir, 'cuke.yml');
  const config = parse(readFileSync(file, 'utf8'));
  config.lint.patterns = [{ pattern: `\\b${word}\\b`, regions: ['step'], stepKinds: ['then'] }];
  writeFileSync(file, stringify(config));
});

Then('lint reports no diagnostics', function () {
  assert.equal(this.result.status, 0, this.result.stderr);
  assert.deepEqual(JSON.parse(this.result.stdout).diagnostics, []);
});

Then('lint reports:', function (table) {
  const { diagnostics } = JSON.parse(this.result.stdout);
  assert.deepEqual(diagnostics.map(({ line, severity, rule }) => ({ line: String(line), severity, rule })), table.hashes());
  assert.equal(this.result.status, diagnostics.some(diagnostic => diagnostic.severity === 'error') ? 1 : 0, this.result.stderr);
});

Given('the tag convention:', function (content) {
  const file = join(this.dir, 'cuke.yml');
  const config = parse(readFileSync(file, 'utf8'));
  config.lint.tagConventions = [parse(content)];
  writeFileSync(file, stringify(config));
});
