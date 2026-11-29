import { basename } from 'node:path';
import { dialects } from '@cucumber/gherkin';
import type { GherkinDocument } from '@cucumber/messages';
import type { Reporter } from './diagnostics.js';
import { checkPatterns, type PatternRegion, type StepKind } from './patterns.js';

export { lintRules } from './lint-rules.js';
export type { Severity, LintRule, LintConfig, TagConvention } from './lint-rules.js';
import { lintRules, type LintRule, type LintConfig } from './lint-rules.js';
import { checkTags } from './lint-tags.js';
import { checkComments } from './lint-comments.js';
import { tableCellSource } from './source-map.js';

export function checkLint(document: GherkinDocument, source: string, path: string, reporter: Reporter, config?: LintConfig, spellEnabled = false): void {
  const tagLines = checkTags(document, path, reporter, config, spellEnabled);
  const lines = source.split(/\r?\n/u);
  checkComments(document, source, path, reporter, tagLines, config);
  const dialect = dialects[document.feature?.language ?? 'en'];
  const headers = dialect ? [...dialect.feature, ...dialect.background, ...dialect.rule, ...dialect.scenario, ...dialect.scenarioOutline, ...dialect.examples] : [];
  const steps = dialect ? [...dialect.given, ...dialect.when, ...dialect.then, ...dialect.and, ...dialect.but] : [];
  const proseSeverity = config?.rules?.['keyword-in-prose'] ?? lintRules['keyword-in-prose'].defaultSeverity;
  const quoteSeverity = config?.rules?.['unterminated-quote'] ?? lintRules['unterminated-quote'].defaultSeverity;
  function checkQuotes(parts: { text: string; line: number }[]): void {
    if (quoteSeverity === 'off') return;
    let opening: { line: number; column: number } | undefined;
    for (const part of parts) {
      for (let i = 0; i < part.text.length; i++) {
        if (part.text[i] !== '"') continue;
        let slashes = 0;
        while (i - slashes - 1 >= 0 && part.text[i - slashes - 1] === '\\') slashes++;
        if (slashes % 2) continue;
        opening = opening ? undefined : { line: part.line, column: Array.from(part.text.slice(0, i)).length + 1 };
      }
    }
    if (opening) reporter.report({ category: 'lint', path, ...opening, rule: 'unterminated-quote', severity: quoteSeverity, message: 'Unterminated double quotation' });
  }
  function description(node: { location: { line: number }; description: string }): void {
    if (!node.description) return;
    let index = node.location.line;
    const parts: { text: string; line: number }[] = [];
    for (const line of node.description.split('\n')) {
      while (index < lines.length && lines[index] !== line) index++;
      if (index >= lines.length) break;
      parts.push({ text: lines[index], line: index + 1 });
      index++;
    }
    checkQuotes(parts);
    let quoted = false;
    for (const part of parts) {
      quotationText(part.text, part.line, 1);
      quoted = patternText('prose', part.text, part.line, 1, undefined, quoted);
    }
    if (proseSeverity !== 'off') for (const part of parts) {
      const text = part.text.trimStart();
      const keyword = headers.find(value => text.startsWith(`${value}:`)) ?? steps.find(value => text.startsWith(value));
      if (keyword) reporter.report({ category: 'lint', path, line: part.line, column: part.text.length - text.length + 1, rule: 'keyword-in-prose', severity: proseSeverity, keyword: keyword.trim() });
    }
  }
  type Step = import('@cucumber/messages').Step;
  type Phase = 'given' | 'when' | 'then';
  function kind(step: Step): Phase | 'conjunction' {
    const keyword = step.keyword;
    if (dialect?.and.includes(keyword) || dialect?.but.includes(keyword) || keyword.trim() === '*') return 'conjunction';
    if (dialect?.given.includes(keyword)) return 'given';
    if (dialect?.when.includes(keyword)) return 'when';
    if (dialect?.then.includes(keyword)) return 'then';
    return 'conjunction';
  }
  function report(rule: LintRule, location: { line: number; column?: number }, message: string, details?: { subject: 'scenario' | 'background'; count: number; limit: number }): void {
    const level = config?.rules?.[rule] ?? lintRules[rule].defaultSeverity;
    if (level !== 'off') reporter.report({ category: 'lint', path, ...location, rule, severity: level, message, ...details });
  }
  function patternText(region: PatternRegion, text: string, line: number, column: number, stepKind?: StepKind, quotedAtStart = false): boolean {
    return checkPatterns(config?.patterns ?? [], region, text, path, line, column, reporter, config?.rules?.['restricted-pattern'] ?? lintRules['restricted-pattern'].defaultSeverity, stepKind, quotedAtStart);
  }
  function quotationText(text: string, line: number, column: number): void {
    if ((config?.rules?.['quotation-style'] ?? lintRules['quotation-style'].defaultSeverity) === 'off') return;
    const expected = config?.quotation?.expected ?? { start: '"', end: '"' };
    function find(mark: string, from: number): number {
      let found = text.indexOf(mark, from);
      while (found >= 0) {
        let slashes = 0;
        while (found - slashes - 1 >= 0 && text[found - slashes - 1] === '\\') slashes++;
        if (!(slashes % 2)) return found;
        found = text.indexOf(mark, found + mark.length);
      }
      return -1;
    }
    let position = 0;
    while (position < text.length) {
      let match: { start: number; end: number; pair: { start: string; end: string } } | undefined;
      for (const pair of config?.quotation?.disallowed ?? []) {
        const start = find(pair.start, position);
        if (start < 0) continue;
        const end = find(pair.end, start + pair.start.length);
        if (end < 0) continue;
        if (!match || start < match.start || (start === match.start && end < match.end)) match = { start, end, pair };
      }
      if (!match) break;
      const { start, end, pair } = match;
      const content = text.slice(start + pair.start.length, end);
      report('quotation-style', { line, column: column + Array.from(text.slice(0, start)).length }, `Use ${expected.start}${content}${expected.end} instead of ${pair.start}${content}${pair.end}`);
      position = end + pair.end.length;
    }
  }

  function quotationTitle(node: { name: string; location: { line: number } }): void {
    const text = lines[node.location.line - 1] ?? '';
    const offset = text.indexOf(node.name, text.indexOf(':') + 1);
    if (node.name && offset >= 0) {
      const column = Array.from(text.slice(0, offset)).length + 1;
      quotationText(node.name, node.location.line, column);
      patternText('title', node.name, node.location.line, column);
    }
  }
  function quotationStep(step: Step, stepKind?: StepKind): void {
    const text = lines[step.location.line - 1] ?? '';
    const offset = text.indexOf(step.text, (step.location.column ?? 1) - 1);
    if (offset >= 0) quotationText(step.text, step.location.line, Array.from(text.slice(0, offset)).length + 1);
    if (step.docString?.content) {
      const start = step.docString.location.line;
      let quoted = false;
      for (let offset = 0; offset < step.docString.content.split('\n').length; offset++) {
        const raw = lines[start + offset] ?? '';
        quotationText(raw, start + offset + 1, 1);
        quoted = patternText('docstring', raw, start + offset + 1, 1, stepKind, quoted);
      }
    }
    if (step.dataTable) for (const row of step.dataTable.rows) for (const cell of row.cells) quotationCell(cell, stepKind);
  }
  function quotationCell(cell: import('@cucumber/messages').TableCell, stepKind?: StepKind): void {
    const text = lines[cell.location.line - 1] ?? '';
    const mapped = tableCellSource(text, cell);
    const column = Array.from(text.slice(0, mapped.column - 1)).length + 1;
    quotationText(mapped.raw, cell.location.line, column);
    patternText('table', mapped.raw, cell.location.line, column, stepKind);
  }
  function checkSteps(steps: readonly Step[], isBackground: boolean): void {
    let phase: Phase | undefined;
    let highest = -1;
    let previous: Phase | undefined;
    let hasWhen = false;
    let hasThen = false;
    for (const step of steps) {
      if (step.text.trimEnd().endsWith('.')) {
        const text = lines[step.location.line - 1] ?? '';
        report('step-period', { line: step.location.line, column: Array.from(text.slice(0, text.trimEnd().length)).length }, 'Remove the period at the end of the step');
      }
      const current = kind(step);
      const effectiveKind = current === 'conjunction' ? phase : current;
      quotationStep(step, effectiveKind);
      const raw = lines[step.location.line - 1] ?? '';
      const offset = raw.indexOf(step.text, (step.location.column ?? 1) - 1);
      if (offset >= 0) patternText('step', step.text, step.location.line, Array.from(raw.slice(0, offset)).length + 1, effectiveKind);
      if (current === 'conjunction') {
        if (!phase) report('initial-conjunction', step.location, 'Start with Given, When or Then');
      } else {
        if (previous === current) report('use-conjunction', step.location, 'Use a conjunction between steps of the same kind');
        phase = current;
        if (current === 'when') hasWhen = true;
        if (current === 'then') hasThen = true;
        const order = ['given', 'when', 'then'].indexOf(current);
        if (!isBackground && order < highest) report('step-flow', step.location, 'Step is out of Given–When–Then order');
        highest = Math.max(highest, order);
      }
      if (isBackground && phase !== 'given') report('background-given', step.location, 'Backgrounds may only contain Given steps');
      if (!isBackground && phase === 'when' && previous === 'when') report('single-when', step.location, 'Use a single When step');
      previous = phase;
    }
    if (!isBackground && steps.length) {
      if (!hasWhen) report('missing-when', steps[0].location, 'Scenario has no explicit When step');
      if (!hasThen) report('missing-then', steps[0].location, 'Scenario has no explicit Then step');
    }
  }
  function givenChain(steps: readonly Step[]): Step[] {
    const chain: Step[] = [];
    for (const step of steps) {
      const current = kind(step);
      if (current !== 'given' && !(current === 'conjunction' && chain.length)) break;
      if (/<[^<>]+>/u.test(identity(step))) break;
      chain.push(step);
    }
    return chain;
  }
  function identity(step: Step): string {
    return JSON.stringify([step.text, step.dataTable?.rows.map(row => row.cells.map(cell => cell.value)), step.docString && [step.docString.mediaType, step.docString.content]]);
  }
  function compareChains(scenarios: readonly import('@cucumber/messages').Scenario[], backgrounds: readonly import('@cucumber/messages').Background[]): void {
    const chains = scenarios.map(item => givenChain(item.steps));
    const inherited = backgrounds.map(item => givenChain(item.steps));
    for (const chain of chains) for (const background of inherited) {
      for (let i = 0; i < Math.min(chain.length, background.length) && identity(chain[i]) === identity(background[i]); i++) {
        report('use-background', chain[i].location, 'Given step is already in a Background');
      }
    }
    if (chains.length < 2) return;
    for (let i = 0; chains.every(chain => i < chain.length && identity(chain[i]) === identity(chains[0][i])); i++) {
      for (const chain of chains) {
        if (!inherited.some(background => background.length > i && chain.slice(0, i + 1).every((step, index) => identity(step) === identity(background[index])))) {
          report('use-background', chain[i].location, 'Given step is shared by all scenarios; consider a Background');
        }
      }
    }
  }
  function checkName(node: { name: string; location: { line: number; column?: number } }): void {
    const name = node.name.trim();
    if (!name) return;
    const letter = name.match(/\p{L}/u)?.[0];
    const capitalization = config?.nameCapitalization ?? 'upper';
    if (letter && letter !== (capitalization === 'upper' ? letter.toLocaleUpperCase() : letter.toLocaleLowerCase())) report('name-capitalization', node.location, `Name must start with a ${capitalization === 'upper' ? 'capital' : 'lowercase'} letter`);
  }
  const scenarioNames = new Set<string>();
  function scenario(node: import('@cucumber/messages').Scenario, next?: import('@cucumber/messages').Scenario): void {
    description(node);
    checkName(node);
    quotationTitle(node);
    const name = node.name.trim();
    if (!name) report('scenario-name', node.location, 'Scenario has no name');
    else if (scenarioNames.has(name)) report('duplicate-scenario-name', node.location, `Duplicate Scenario name: ${name}`);
    if (name) scenarioNames.add(name);
    checkSteps(node.steps, false);
    const limit = config?.maxScenarioSteps ?? 15;
    if (node.steps.length > limit) report('scenario-size', node.location, `Scenario has ${node.steps.length} steps; maximum is ${limit}`, { subject: 'scenario', count: node.steps.length, limit });
    const emptySeverity = config?.rules?.['empty-scenario'] ?? lintRules['empty-scenario'].defaultSeverity;
    if (!node.steps.length && emptySeverity !== 'off') {
      const hint = next && (next.location.column ?? 1) > (node.location.column ?? 1) ? { suspiciousLine: next.location.line, suspiciousKeyword: next.keyword } : {};
      reporter.report({ category: 'lint', path, ...node.location, rule: 'empty-scenario', severity: emptySeverity, ...hint });
    }
    for (const step of node.steps) checkQuotes([{ text: lines[step.location.line - 1] ?? '', line: step.location.line }]);
    checkExamples(node);
  }
  function checkExamples(node: import('@cucumber/messages').Scenario): void {
    const isOutline = dialect?.scenarioOutline.includes(node.keyword) || node.examples.length > 0;
    if (isOutline) {
      if (!node.examples.length) report('outline-examples', node.location, 'Scenario Outline has no Examples');
      const count = node.examples.reduce((total, example) => total + example.tableBody.length, 0);
      const minimum = config?.minimumExampleRows ?? 2;
      if (count < minimum) report('minimum-examples', node.location, `Scenario Outline has ${count} example rows; expected at least ${minimum}`);
    }
    const usedText = [node.name, ...node.steps.flatMap(step => [step.text, step.docString?.content ?? '', step.docString?.mediaType ?? '', ...step.dataTable?.rows.flatMap(row => row.cells.map(cell => cell.value)) ?? []])].join('\n');
    const used = new Set(Array.from(usedText.matchAll(/<([^<>]+)>/gu), match => match[1]));
    for (const example of node.examples) {
      description(example);
      quotationTitle(example);
      for (const row of [example.tableHeader, ...example.tableBody]) if (row) for (const cell of row.cells) quotationCell(cell);
      for (const cell of example.tableHeader?.cells ?? []) {
        if (!used.has(cell.value)) report('unused-example-variable', cell.location, `Examples column "${cell.value}" is not used in the Scenario Outline`);
      }
      if (!example.name.trim()) report('examples-name', example.location, 'Examples block has no name');
      if (!example.tableHeader || !example.tableBody.length) report('examples-table', example.location, 'Examples table needs a header and at least one body row');
    }
  }
  function background(node: import('@cucumber/messages').Background, scenarioCount: number): void {
    if (scenarioCount === 1) report('background-only-scenario', node.location, 'Background applies to only one scenario');
    description(node);
    quotationTitle(node);
    checkSteps(node.steps, true);
    if (!node.steps.length) report('empty-background', node.location, 'Background has no steps');
    const limit = config?.maxBackgroundSteps ?? 15;
    if (node.steps.length > limit) report('scenario-size', node.location, `Background has ${node.steps.length} steps; maximum is ${limit}`, { subject: 'background', count: node.steps.length, limit });
    for (const step of node.steps) checkQuotes([{ text: lines[step.location.line - 1] ?? '', line: step.location.line }]);
  }
  const feature = document.feature;
  if (!feature) { report('empty-feature', { line: 1, column: 1 }, 'Feature file has no scenarios'); return; }
  if (!feature.children.some(child => child.scenario || child.rule?.children.some(nested => nested.scenario))) report('empty-feature', feature.location, 'Feature has no scenarios');
  checkName(feature);
  quotationTitle(feature);
  if (feature.name.trim()) {
    const normalization = config?.filenameNormalization ?? 'kebab-case';
    const normalize = (value: string) => normalization === 'exact' ? value : value.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, normalization === 'kebab-case' ? '-' : '_').replace(/^[-_]+|[-_]+$/gu, '');
    const expected = normalize(feature.name.trim());
    if (normalize(basename(path, '.feature')) !== expected) report('feature-filename', feature.location, `Feature name does not match filename; expected ${expected}.feature`);
  }
  if (!feature.name.trim()) report('feature-name', feature.location, 'Feature has no name');
  if (!feature.description.trim()) report('feature-description', feature.location, 'Feature has no description');
  description(feature);
  const featureBackgrounds = feature.children.flatMap(child => child.background ? [child.background] : []);
  compareChains(feature.children.flatMap(child => child.scenario ? [child.scenario] : []), featureBackgrounds);
  for (const child of feature.children) if (child.rule) {
    compareChains(child.rule.children.flatMap(nested => nested.scenario ? [nested.scenario] : []), [...featureBackgrounds, ...child.rule.children.flatMap(nested => nested.background ? [nested.background] : [])]);
  }
  for (const [index, child] of feature.children.entries()) {
    if (child.background) background(child.background, feature.children.reduce((count, item) => count + (item.scenario ? 1 : item.rule?.children.filter(nested => nested.scenario).length ?? 0), 0));
    if (child.scenario) scenario(child.scenario, feature.children[index + 1]?.scenario);
    if (child.rule) {
      description(child.rule);
      quotationTitle(child.rule);
      for (const [index, nested] of child.rule.children.entries()) {
        if (nested.background) background(nested.background, child.rule.children.filter(item => item.scenario).length);
        if (nested.scenario) scenario(nested.scenario, child.rule.children[index + 1]?.scenario);
      }
    }
  }

}
