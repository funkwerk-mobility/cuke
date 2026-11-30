import { test, assert } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function page(search = '', response) {
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    addEventListener(name, handler) { this[name] = handler; }
    querySelectorAll() { return []; }
  }
  const elements = new Map();
  const document = {
    createElement: tag => new Element(tag),
    createTextNode: textContent => ({ textContent }),
    querySelector: selector => {
      if (selector === '#report-data') return null;
      if (!elements.has(selector)) elements.set(selector, new Element(selector));
      return elements.get(selector);
    },
  };
  const requests = [];
  const fetch = url => { requests.push(url); return response ?? new Promise(() => {}); };
  const context = vm.createContext({ document, location: { search }, URLSearchParams, fetch });
  const html = readFileSync(new URL('../src/report-template.html', import.meta.url), 'utf8');
  vm.runInContext(html.match(/<script>([\s\S]*?)<\/script>/u)[1], context);
  return { context, elements, requests };
}

function descendants(node) {
  return [node, ...(node.children ?? []).flatMap(descendants)];
}

test('report loads the neighbouring JSON by default or the URL override', () => {
  assert.deepStrictEqual(page().requests, ['report.json']);
  assert.deepStrictEqual(page('?report=other.json').requests, ['other.json']);
});

test('report labels check categories and expands at most 100 diagnostics', () => {
  const { context, elements } = page();
  const findings = Array.from({ length: 100 }, (_, i) => ({ path: 'features/nested/example.feature', rule: 'unknown-word', severity: 'warning', category: ['format', 'lint', 'spell'][i % 3], word: 'bad' }));
  context.findings = findings;
  vm.runInContext('render({diagnostics: findings, fixes: []})', context);
  let nodes = descendants(elements.get('#report'));
  assert.isTrue(nodes.filter(node => node.tag === 'details').every(node => node.open));
  for (const label of ['Format', 'Lint', 'Spell']) assert.isTrue(nodes.some(node => node.className === 'category' && node.textContent === label));
  findings.push(findings[0]);
  vm.runInContext('render({diagnostics: findings, fixes: []})', context);
  nodes = descendants(elements.get('#report'));
  assert.isTrue(nodes.filter(node => node.tag === 'details').every(node => !node.open));
});


test('offers file selection when loading fails and replaces it after selection', async () => {
  const { elements } = page('', Promise.reject(new Error('Load failed')));
  await new Promise(resolve => setTimeout(resolve, 0));
  const report = elements.get('#report');
  const input = descendants(report).find(node => node.tag === 'input');
  assert.isDefined(input);
  assert.notInclude(descendants(report).map(node => node.textContent), 'Loading report…');
  input.files = [{ text: async () => JSON.stringify({ diagnostics: [], fixes: [] }) }];
  await input.change();
  assert.isUndefined(descendants(report).find(node => node.tag === 'input'));
  assert.isTrue(descendants(report).some(node => node.textContent === 'No diagnostics.'));
});


test('report recognizes check categories in older JSON without category fields', () => {
  const { context, elements } = page();
  context.findings = ['format', 'comment', 'unknown-word', 'parse-error'].map(rule => ({ path: 'example.feature', rule, severity: 'error' }));
  vm.runInContext('render({diagnostics: findings})', context);
  const labels = descendants(elements.get('#report')).filter(node => node.className === 'category').map(node => node.textContent);
  assert.deepStrictEqual(labels, ['Format', 'Lint', 'Spell', 'Other']);
});

test('report explains structured scenario size findings', () => {
  const { context, elements } = page();
  context.findings = [{ path: 'example.feature', category: 'lint', rule: 'scenario-size', severity: 'error', subject: 'background', count: 16, limit: 15 }];
  vm.runInContext('render({diagnostics: findings})', context);
  const text = descendants(elements.get('#report')).map(node => node.textContent).join(' ');
  assert.include(text, 'background has 16 steps; maximum is 15');
});


test('filters findings by severity and category together', () => {
  const { context, elements } = page();
  context.findings = [
    { rule: 'format', category: 'format', severity: 'error' },
    { rule: 'comment', category: 'lint', severity: 'warning' },
    { rule: 'parse-error', severity: 'error' },
  ];
  vm.runInContext('render({diagnostics: findings})', context);
  elements.get('#severity').value = 'error';
  elements.get('#category').value = 'other';
  elements.get('#category').change();
  const text = descendants(elements.get('#report')).map(node => node.textContent).join(' ');
  assert.include(text, 'Could not parse feature');
  assert.notInclude(text, 'Formatting differs');
  assert.notInclude(text, 'Avoid comments');
  elements.get('#severity').value = 'warning';
  elements.get('#severity').change();
  assert.isTrue(descendants(elements.get('#report')).some(node => node.textContent === 'No matching diagnostics.'));
});
