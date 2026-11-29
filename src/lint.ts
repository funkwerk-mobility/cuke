import { basename } from 'node:path';
import { dialects } from '@cucumber/gherkin';
import type { GherkinDocument } from '@cucumber/messages';
import type { Reporter } from './diagnostics.js';
import { checkPatterns, type RestrictedPattern, type PatternRegion, type StepKind } from './patterns.js';
import { tagPolicy } from './spelling-tags.js';

export type Severity = 'off' | 'warning' | 'error';
export const lintRules = {
  comment: { label: 'Comments', defaultSeverity: 'warning' },
  'unterminated-quote': { label: 'Unterminated double quotes', defaultSeverity: 'error' },
  'empty-feature': { label: 'Features without scenarios', defaultSeverity: 'off' },
  'empty-background': { label: 'Empty Backgrounds', defaultSeverity: 'off' },
  'background-only-scenario': { label: 'Backgrounds used by only one scenario', defaultSeverity: 'off' },
  'scenario-size': { label: 'Too many steps in scenarios or Backgrounds', defaultSeverity: 'off' },
  'empty-scenario': { label: 'Empty scenarios', defaultSeverity: 'error' },
  'keyword-in-prose': { label: 'Keywords in prose', defaultSeverity: 'warning' },
  'step-flow': { label: 'Given–When–Then order', defaultSeverity: 'off' },
  'initial-conjunction': { label: 'Initial conjunctions', defaultSeverity: 'off' },
  'missing-when': { label: 'Missing When steps', defaultSeverity: 'off' },
  'missing-then': { label: 'Missing Then steps', defaultSeverity: 'off' },
  'single-when': { label: 'Consecutive When steps', defaultSeverity: 'off' },
  'use-conjunction': { label: 'Conjunctions between steps of the same kind', defaultSeverity: 'off' },
  'background-given': { label: 'Only Given steps in Backgrounds', defaultSeverity: 'off' },
  'use-background': { label: 'Repeated Given chains', defaultSeverity: 'off' },
  'name-capitalization': { label: 'Name capitalization', defaultSeverity: 'off' },
  'feature-filename': { label: 'Feature name matches filename', defaultSeverity: 'off' },
  'feature-name': { label: 'Feature names', defaultSeverity: 'off' },
  'scenario-name': { label: 'Scenario names', defaultSeverity: 'off' },
  'feature-description': { label: 'Feature descriptions', defaultSeverity: 'off' },
  'duplicate-scenario-name': { label: 'Duplicate Scenario names', defaultSeverity: 'off' },
  'examples-name': { label: 'Examples block names', defaultSeverity: 'off' },
  'examples-table': { label: 'Examples table headers and rows', defaultSeverity: 'off' },
  'outline-examples': { label: 'Scenario Outlines without Examples', defaultSeverity: 'off' },
  'minimum-examples': { label: 'Minimum Examples rows', defaultSeverity: 'off' },
  'unused-example-variable': { label: 'Unused Examples columns', defaultSeverity: 'off' },
  'tag-form': { label: 'Tag value forms', defaultSeverity: 'off' },
  'tag-dependency': { label: 'Required companion tags', defaultSeverity: 'off' },
  'duplicate-tag': { label: 'Duplicate tags', defaultSeverity: 'off' },
  'restricted-tag': { label: 'Restricted tags', defaultSeverity: 'off' },
  'obsolete-tag': { label: 'Obsolete tags', defaultSeverity: 'off' },
  'superfluous-tag': { label: 'Inherited tags repeated on children', defaultSeverity: 'off' },
  'homogeneous-tag': { label: 'Tags shared by all siblings', defaultSeverity: 'off' },
  'quotation-style': { label: 'Disallowed quotation styles', defaultSeverity: 'off' },
  'step-period': { label: 'Periods at the end of steps', defaultSeverity: 'off' },
  'restricted-pattern': { label: 'Restricted language patterns', defaultSeverity: 'warning' },
  'spelling-option': { label: 'Invalid spelling tags', defaultSeverity: 'warning' },
} as const satisfies Record<string, { label: string; defaultSeverity: Severity }>;
export type LintRule = keyof typeof lintRules;
export type TagConvention = { tag: string; equals?: 'required' | 'prohibited'; parentheses?: 'required' | 'prohibited'; value?: string; requires?: string };
export type LintConfig = { rules?: Partial<Record<LintRule, Severity>>; commentExceptions?: string[]; minimumExampleRows?: number; maxScenarioSteps?: number; maxBackgroundSteps?: number; nameCapitalization?: 'upper' | 'lower'; filenameNormalization?: 'exact' | 'kebab-case' | 'snake_case'; tagConventions?: TagConvention[]; restrictedTags?: string[]; obsoleteTags?: string[]; patterns?: RestrictedPattern[]; quotation?: { disallowed?: { start: string; end: string }[]; expected?: { start: string; end: string } } };

export function checkLint(document: GherkinDocument, source: string, path: string, reporter: Reporter, config?: LintConfig, spellEnabled = false): void {
  const tagSeverity = config?.rules?.['spelling-option'] ?? lintRules['spelling-option'].defaultSeverity;
  function validateTags(tags: readonly import('@cucumber/messages').Tag[], feature = false): void {
    if (!spellEnabled && tagSeverity === 'off') return;
    tagPolicy(tags, (tag, message) => reporter.report({ category: spellEnabled ? 'spell' : 'lint', path, ...tag.location, rule: 'spelling-option', severity: spellEnabled ? 'error' : tagSeverity as 'warning' | 'error', message: `${message}: ${tag.name}` }), feature);
  }
  if (document.feature) {
    validateTags(document.feature.tags, true);
    function scenarioTagsForValidation(scenario: import('@cucumber/messages').Scenario): void {
      validateTags(scenario.tags);
      for (const examples of scenario.examples) validateTags(examples.tags);
    }
    for (const child of document.feature.children) {
      if (child.scenario) scenarioTagsForValidation(child.scenario);
      if (child.rule) {
        validateTags(child.rule.tags);
        for (const nested of child.rule.children) if (nested.scenario) scenarioTagsForValidation(nested.scenario);
      }
    }
  }
  type Tagged = { tags: readonly import('@cucumber/messages').Tag[] };
  function checkTags(node: Tagged, inherited: Set<string>): Set<string> {
    const local = new Set<string>();
    const available = new Set([...inherited, ...node.tags.map(tag => tag.name)]);
    for (const tag of node.tags) {
      function finding(rule: LintRule, message: string, details?: { tag: string; expected: string }): void {
        const severity = config?.rules?.[rule] ?? lintRules[rule].defaultSeverity;
        if (severity !== 'off') reporter.report({ category: 'lint', path, ...tag.location, rule, severity, message, ...details });
      }
      for (const convention of config?.tagConventions ?? []) {
        if (tag.name !== convention.tag && !tag.name.startsWith(`${convention.tag}=`) && !tag.name.startsWith(`${convention.tag}(`)) continue;
        const suffix = tag.name.slice(convention.tag.length);
        const equals = suffix.startsWith('=');
        const parentheses = suffix.startsWith('(') && suffix.endsWith(')');
        const value = equals ? suffix.slice(1) : parentheses ? suffix.slice(1, -1) : undefined;
        if ((convention.equals === 'required' && (!equals || !value)) || (convention.equals === 'prohibited' && equals) || (convention.parentheses === 'required' && (!parentheses || !value)) || (convention.parentheses === 'prohibited' && suffix.startsWith('(')) || (convention.value !== undefined && (value === undefined || !new RegExp(convention.value, 'u').test(value)))) {
          const expected = [convention.equals && `equals ${convention.equals}`, convention.parentheses && `parentheses ${convention.parentheses}`, convention.value && `value matching ${convention.value}`].filter(Boolean).join(', ');
          finding('tag-form', `Tag ${tag.name}: expected ${expected}`, { tag: tag.name, expected });
        }
        if (convention.requires && ![...available].some(name => name !== tag.name && new RegExp(convention.requires!, 'u').test(name))) finding('tag-dependency', `Tag ${tag.name} requires a tag matching ${convention.requires}`, { tag: tag.name, expected: convention.requires });
      }
      if (local.has(tag.name)) finding('duplicate-tag', `Duplicate tag: ${tag.name}`);
      if (inherited.has(tag.name)) finding('superfluous-tag', `Tag already inherited: ${tag.name}`);
      if (config?.restrictedTags?.includes(tag.name)) finding('restricted-tag', `Restricted tag: ${tag.name}`);
      if (config?.obsoleteTags?.includes(tag.name)) finding('obsolete-tag', `Obsolete tag: ${tag.name}`);
      local.add(tag.name);
    }
    return new Set([...inherited, ...local]);
  }
  function homogeneous(nodes: readonly Tagged[]): void {
    if (nodes.length < 2) return;
    const level = config?.rules?.['homogeneous-tag'] ?? lintRules['homogeneous-tag'].defaultSeverity;
    if (level === 'off') return;
    const common = new Set(nodes[0].tags.map(tag => tag.name));
    for (const node of nodes.slice(1)) for (const name of common) if (!node.tags.some(tag => tag.name === name)) common.delete(name);
    for (const name of common) {
      if (name.startsWith('@spell.') || name.startsWith('@spell=') || name.startsWith('@spellchecker-') || /^@spell-(?:prose|content|quotes|tables|dataTables|examples|docStrings)=/u.test(name) || name.startsWith('@step-data-table-header')) continue;
      const tag = nodes[0].tags.find(item => item.name === name)!;
      reporter.report({ category: 'lint', path, ...tag.location, rule: 'homogeneous-tag', severity: level, message: `Tag ${name} appears on all siblings; consider moving it to their parent` });
    }
  }
  if (document.feature) {
    function scenario(node: import('@cucumber/messages').Scenario, inherited: Set<string>): void {
      const tags = checkTags(node, inherited);
      homogeneous(node.examples);
      for (const example of node.examples) checkTags(example, tags);
    }
    const featureTags = checkTags(document.feature, new Set());
    const siblings: Tagged[] = document.feature.children.flatMap<Tagged>(child => child.scenario ? [child.scenario] : child.rule ? [child.rule] : []);
    homogeneous(siblings);
    for (const child of document.feature.children) {
      if (child.scenario) scenario(child.scenario, featureTags);
      if (child.rule) {
        const ruleTags = checkTags(child.rule, featureTags);
        const scenarios = child.rule.children.flatMap(item => item.scenario ? [item.scenario] : []);
        homogeneous(scenarios);
        for (const nested of scenarios) scenario(nested, ruleTags);
      }
    }
  }
  const lines = source.split(/\r?\n/u);
  const severity = config?.rules?.comment ?? lintRules.comment.defaultSeverity;
  const exceptions = (config?.commentExceptions ?? []).map(pattern => new RegExp(pattern, 'u'));
  if (severity !== 'off') for (const comment of document.comments ?? []) {
    const text = comment.text.trimStart();
    if (/^#\s*language\s*:/u.test(text) || /^#\s*style:\s*column-header\s*$/u.test(text) || exceptions.some(pattern => pattern.test(text))) continue;
    reporter.report({ category: 'lint', path, line: comment.location.line, column: (lines[comment.location.line - 1]?.indexOf('#') ?? 0) + 1, rule: 'comment', severity, message: 'Avoid comments' });
  }
  const tagLines = new Set<number>();
  const featureTags = document.feature;
  function addTags(tags: readonly { location: { line: number } }[]): void {
    for (const tag of tags) tagLines.add(tag.location.line);
  }
  function scenarioTags(scenario: import('@cucumber/messages').Scenario): void {
    addTags(scenario.tags);
    for (const example of scenario.examples) addTags(example.tags);
  }
  if (featureTags) {
    addTags(featureTags.tags);
    for (const child of featureTags.children) {
      if (child.scenario) scenarioTags(child.scenario);
      if (child.rule) {
        addTags(child.rule.tags);
        for (const nested of child.rule.children) if (nested.scenario) scenarioTags(nested.scenario);
      }
    }
  }
  if (severity !== 'off') for (const line of tagLines) {
    const text = lines[line - 1] ?? '';
    const marker = /\s#/u.exec(text);
    if (!marker) continue;
    const column = marker.index + 2;
    const comment = text.slice(column - 1);
    if (/^#\s*language\s*:/u.test(comment) || /^#\s*style:\s*column-header\s*$/u.test(comment) || exceptions.some(pattern => pattern.test(comment))) continue;
    reporter.report({ category: 'lint', path, line, column, rule: 'comment', severity, message: 'Avoid comments' });
  }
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
      if (keyword) reporter.report({ category: 'lint', path, line: part.line, column: part.text.length - text.length + 1, rule: 'keyword-in-prose', severity: proseSeverity, message: `Gherkin keyword ${keyword.trim()} at the start of prose` });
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
    const start = (cell.location.column ?? 1) - 1;
    let end = start;
    while (end < text.length) {
      if (text[end] === '\\') { end += 2; continue; }
      if (text[end] === '|') break;
      end++;
    }
    const column = Array.from(text.slice(0, start)).length + 1;
    quotationText(text.slice(start, end), cell.location.line, column);
    patternText('table', text.slice(start, end), cell.location.line, column, stepKind);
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
      const hint = next && (next.location.column ?? 1) > (node.location.column ?? 1) ? `; line ${next.location.line}: ${next.keyword} may be prose` : '';
      reporter.report({ category: 'lint', path, ...node.location, rule: 'empty-scenario', severity: emptySeverity, message: `Scenario has no steps${hint}` });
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
