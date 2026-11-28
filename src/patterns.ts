import type { Reporter } from './diagnostics.js';

export type PatternRegion = 'title' | 'prose' | 'step' | 'table' | 'docstring';
export type StepKind = 'given' | 'when' | 'then';
export type RestrictedPattern = {
  pattern: string;
  regions: PatternRegion[];
  stepKinds?: StepKind[];
  severity?: 'off' | 'warning' | 'error';
  includeQuoted?: boolean;
  ignoreCase?: boolean;
};

export function validatePatterns(value: unknown, file: string): asserts value is RestrictedPattern[] {
  if (!Array.isArray(value)) throw new Error(`${file}: lint.patterns must be a list`);
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error(`${file}: each lint.patterns entry must be a mapping`);
    if (Object.keys(item).some(key => !['pattern', 'regions', 'stepKinds', 'severity', 'includeQuoted', 'ignoreCase'].includes(key))) throw new Error(`${file}: unknown lint.patterns setting`);
    if (typeof item.pattern !== 'string' || !item.pattern) throw new Error(`${file}: lint pattern must be a nonempty regular expression`);
    try { new RegExp(item.pattern, 'u'); } catch { throw new Error(`${file}: invalid lint pattern regular expression`); }
    if (!Array.isArray(item.regions) || !item.regions.length || item.regions.some((region: unknown) => (typeof region !== 'string' || !['title', 'prose', 'step', 'table', 'docstring'].includes(region)))) throw new Error(`${file}: lint pattern regions must be a nonempty list of title, prose, step, table or docstring`);
    if (item.stepKinds !== undefined && (!Array.isArray(item.stepKinds) || !item.stepKinds.length || item.stepKinds.some((kind: unknown) => (typeof kind !== 'string' || !['given', 'when', 'then'].includes(kind))) || !item.regions.some((region: string) => ['step', 'table', 'docstring'].includes(region)))) throw new Error(`${file}: lint pattern stepKinds must be a nonempty list of given, when or then and requires a step, table or docstring region`);
    if (item.severity !== undefined && !['off', 'warning', 'error'].includes(item.severity)) throw new Error(`${file}: invalid lint pattern severity`);
    for (const key of ['includeQuoted', 'ignoreCase']) if (item[key] !== undefined && typeof item[key] !== 'boolean') throw new Error(`${file}: lint pattern ${key} must be a boolean`);
  }
}

export function checkPatterns(patterns: readonly RestrictedPattern[], region: PatternRegion, text: string, path: string, line: number, column: number, reporter: Reporter, fallback: 'off' | 'warning' | 'error', kind?: StepKind, quotedAtStart = false): boolean {
  let inQuote = quotedAtStart;
  const quoted = Array.from({ length: text.length }, () => false);
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') {
      let slashes = 0;
      while (i - slashes - 1 >= 0 && text[i - slashes - 1] === '\\') slashes++;
      if (!(slashes % 2)) { inQuote = !inQuote; quoted[i] = true; continue; }
    }
    quoted[i] = inQuote;
  }
  if (fallback === 'off') return inQuote;
  for (const item of patterns) {
    const severity = item.severity ?? fallback;
    if (severity === 'off' || !item.regions.includes(region) || (['step', 'table', 'docstring'].includes(region) && item.stepKinds && (!kind || !item.stepKinds.includes(kind)))) continue;
    const expression = new RegExp(item.pattern, item.ignoreCase ? 'giu' : 'gu');
    for (const match of text.matchAll(expression)) {
      const touchesQuote = match[0] ? quoted.slice(match.index, match.index + match[0].length).some(Boolean) : (quoted[match.index] ?? quoted[match.index - 1] ?? false);
      if (!item.includeQuoted && touchesQuote) continue;
      reporter.report({ category: 'lint', path, line, column: column + Array.from(text.slice(0, match.index)).length, rule: 'restricted-pattern', severity, pattern: item.pattern, match: match[0], message: `Restricted pattern ${JSON.stringify(item.pattern)} matched ${JSON.stringify(match[0])}` });
    }
  }
  return inQuote;
}
