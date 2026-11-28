import type { GherkinDocument } from '@cucumber/messages';
import type { Reporter } from './diagnostics.js';

export type Severity = 'off' | 'warning' | 'error';
export type LintRule = 'comment' | 'unterminated-quote' | 'empty-scenario';
export type LintConfig = { rules?: Partial<Record<LintRule, Severity>>; commentExceptions?: string[] };

export function checkLint(document: GherkinDocument, source: string, path: string, reporter: Reporter, config?: LintConfig): void {
  const lines = source.split(/\r?\n/u);
  const severity = config?.rules?.comment ?? 'warning';
  const exceptions = (config?.commentExceptions ?? []).map(pattern => new RegExp(pattern, 'u'));
  if (severity !== 'off') for (const comment of document.comments ?? []) {
    const text = comment.text.trimStart();
    if (/^#\s*language\s*:/u.test(text) || /^#\s*style:\s*column-header\s*$/u.test(text) || exceptions.some(pattern => pattern.test(text))) continue;
    reporter.report({ path, line: comment.location.line, column: (lines[comment.location.line - 1]?.indexOf('#') ?? 0) + 1, rule: 'comment', severity, message: 'Avoid comments' });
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
    reporter.report({ path, line, column, rule: 'comment', severity, message: 'Avoid comments' });
  }
  const quoteSeverity = config?.rules?.['unterminated-quote'] ?? 'error';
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
    if (opening) reporter.report({ path, ...opening, rule: 'unterminated-quote', severity: quoteSeverity, message: 'Unterminated double quotation' });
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
  }
  function scenario(node: import('@cucumber/messages').Scenario): void {
    description(node);
    const emptySeverity = config?.rules?.['empty-scenario'] ?? 'error';
    if (!node.steps.length && emptySeverity !== 'off') reporter.report({ path, ...node.location, rule: 'empty-scenario', severity: emptySeverity, message: 'Scenario has no steps' });
    for (const step of node.steps) checkQuotes([{ text: lines[step.location.line - 1] ?? '', line: step.location.line }]);
    for (const example of node.examples) description(example);
  }
  function background(node: import('@cucumber/messages').Background): void {
    description(node);
    for (const step of node.steps) checkQuotes([{ text: lines[step.location.line - 1] ?? '', line: step.location.line }]);
  }
  const feature = document.feature;
  if (!feature) return;
  description(feature);
  for (const child of feature.children) {
    if (child.background) background(child.background);
    if (child.scenario) scenario(child.scenario);
    if (child.rule) {
      description(child.rule);
      for (const nested of child.rule.children) {
        if (nested.background) background(nested.background);
        if (nested.scenario) scenario(nested.scenario);
      }
    }
  }

}
