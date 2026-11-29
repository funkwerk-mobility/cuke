import type { GherkinDocument } from '@cucumber/messages';
import type { Reporter } from './diagnostics.js';
import { lintRules, type LintConfig } from './lint-rules.js';

export function checkComments(document: GherkinDocument, source: string, path: string, reporter: Reporter, tagLines: Set<number>, config?: LintConfig): void {
  const lines = source.split(/\r?\n/u);
  const severity = config?.rules?.comment ?? lintRules.comment.defaultSeverity;
  const exceptions = (config?.commentExceptions ?? []).map(pattern => new RegExp(pattern, 'u'));
  if (severity !== 'off') for (const comment of document.comments ?? []) {
    const text = comment.text.trimStart();
    if (/^#\s*language\s*:/u.test(text) || /^#\s*style:\s*column-header\s*$/u.test(text) || exceptions.some(pattern => pattern.test(text))) continue;
    reporter.report({ category: 'lint', path, line: comment.location.line, column: (lines[comment.location.line - 1]?.indexOf('#') ?? 0) + 1, rule: 'comment', severity, message: 'Avoid comments' });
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
}
