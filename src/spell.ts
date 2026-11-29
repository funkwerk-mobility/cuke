import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import type { Background, Examples, Feature, Rule, Scenario, TableRow, Tag } from '@cucumber/messages';
import { configuredLocale, mergePolicy, type Policy, type Region, type SpellConfig } from './policies.js';
import type { Reporter } from './diagnostics.js';
import { tagPolicy, type Scope, type Exclusion } from './spelling-tags.js';
import { tableCellSource } from './source-map.js';
import { SpellingDictionaries } from './spelling-dictionaries.js';

type ScopedPolicy = Policy & { specificationLocale: string };

function spellingTags(tags: readonly Tag[], file: string, reporter: Reporter, reportErrors = true, feature = false): Scope {
  return tagPolicy(tags, (tag, message, reason) => {
    if (reportErrors) reporter.report({ category: 'spell', path: file, line: tag.location.line, column: tag.location.column ?? 1, rule: 'spelling-option', severity: 'error', tag: tag.name, reason, message: `${message}: ${tag.name}` });
  }, feature);
}

function combine(base: ScopedPolicy, region: Region, ...scopes: Scope[]): ScopedPolicy {
  let result = { ...base };
  const apply = (policy?: Policy) => {
    if (!policy) return;
    result = mergePolicy(result, policy) as ScopedPolicy;
  };
  for (const scope of scopes) {
    apply(scope.all);
    if (['quotes', 'docStrings', 'dataTables', 'examples'].includes(region)) apply(scope.content);
    if (region === 'dataTables' || region === 'examples') apply(scope.tables);
    apply(scope[region]);
  }
  return result;
}

type FixCandidate = { word: string; path?: string; location: string };
export class SpellingFixes {
  private candidates: FixCandidate[] = [];
  constructor(private reporter: Reporter) {}
  add(candidate: FixCandidate): void { this.candidates.push(candidate); }
  apply(): void {
    const groups = new Map<string, FixCandidate[]>();
    let missingDictionary = false;
    for (const candidate of this.candidates) {
      if (!candidate.path) {
        missingDictionary = true;
        continue;
      }
      groups.set(candidate.path, [...(groups.get(candidate.path) ?? []), candidate]);
    }
    if (missingDictionary) this.reporter.report({ category: 'spell', rule: 'missing-dictionary', severity: 'error', message: 'Cannot fix spelling without a custom dictionary.' });
    for (const [path, candidates] of groups) {
      try {
        const original = existsSync(path) ? readFileSync(path, 'utf8') : '';
        const newline = original.includes('\r\n') ? '\r\n' : '\n';
        const lines = original ? original.split(/\r?\n/u) : [];
        const endsWithNewline = /\r?\n$/u.test(original);
        if (endsWithNewline) lines.pop();
        const existing = new Set(lines.map(line => line.trim().toLocaleLowerCase()));
        const added: string[] = [];
        for (const word of [...new Set(candidates.map(candidate => candidate.word))].sort((a, b) => a.localeCompare(b))) {
          if (existing.has(word.toLocaleLowerCase()) || existing.has(`!${word.toLocaleLowerCase()}`)) continue;
          const index = lines.findIndex(line => line.trim() && !/^[#!]/u.test(line.trim()) && line.trim().localeCompare(word, undefined, { sensitivity: 'base' }) > 0);
          if (index >= 0) lines.splice(index, 0, word); else lines.push(word);
          existing.add(word.toLocaleLowerCase());
          added.push(word);
        }
        if (added.length) {
          writeFileSync(path, lines.join(newline) + (endsWithNewline || !original ? newline : ''), 'utf8');
          for (const word of added) this.reporter.fixed(`Added ${word} to ${path}`);
        }
      } catch (error) {
        this.reporter.report({ category: 'spell', path, rule: 'dictionary-write', severity: 'error', message: error instanceof Error ? error.message : String(error) });
      }
    }
  }
}

export async function checkSpelling(feature: Feature | undefined, source: string, file: string, dictionaryDir: string | undefined, config: SpellConfig = {}, reporter: Reporter, fixes?: SpellingFixes, stepTableHeader = false): Promise<void> {
  if (!feature) return;
  const configuredDefaultLocale = configuredLocale(feature.language, config);
  const lines = source.split(/\r?\n/u);
  const featureScope = spellingTags(feature.tags, file, reporter, !fixes, true);
  stepTableHeader = featureScope.stepHeader ?? stepTableHeader;
  const featureLocale = featureScope.specificationLocale ? configuredLocale(featureScope.specificationLocale, config) : configuredDefaultLocale;
  function specification(scopes: Scope[]): ScopedPolicy {
    const defaultLocale = scopes.reduce((value, scope) => scope.specificationLocale ? configuredLocale(scope.specificationLocale, config) : value, configuredDefaultLocale);
    let result: ScopedPolicy = { locale: defaultLocale, specificationLocale: defaultLocale };
    for (const scope of scopes) if (scope.all) result = mergePolicy(result, scope.all) as ScopedPolicy;
    return result;
  }
  const dictionaries = new SpellingDictionaries(dictionaryDir, config, featureLocale);

  async function text(value: string, line: number, column: number, policy: ScopedPolicy, positions?: number[]) {
    if (!value || policy.off) return;
    const defaultLocale = policy.specificationLocale;
    const issues = await dictionaries.check(value, policy, defaultLocale);
    function diagnostic(offset: number, word: string, forbidden = false) {
      const sourceOffset = column - 1 + (positions?.[offset] ?? offset);
      const sourceColumn = Array.from((lines[line - 1] ?? '').slice(0, sourceOffset)).length + 1;
      const location = `${file}:${line}:${sourceColumn}`;
      if (fixes && forbidden) return;
      if (fixes && !forbidden) {
        const path = dictionaries.destination(defaultLocale);
        fixes.add({ location, word, path });
        return;
      }
      reporter.report({ category: 'spell', path: file, line, column: sourceColumn, rule: forbidden ? 'forbidden-word' : 'unknown-word', severity: 'error', message: `${forbidden ? 'forbidden' : 'unknown'} word: ${word}`, word });
    }
    for (const issue of issues) diagnostic(issue.offset, issue.word, issue.forbidden);
  }
  async function textWithQuotes(value: string, line: number, column: number, policy: ScopedPolicy, quotePolicy: ScopedPolicy) {
    let offset = 0;
    for (const match of value.matchAll(/"(?:\\.|[^"\\])*"/gu)) {
      await text(value.slice(offset, match.index), line, column + offset, policy);
      await text(match[0], line, column + match.index, quotePolicy);
      offset = match.index + match[0].length;
    }
    await text(value.slice(offset), line, column + offset, policy);
  }
  async function header(node: Feature | Rule | Scenario | Background | Examples, policy: ScopedPolicy, prosePolicy: ScopedPolicy, quotePolicy: ScopedPolicy) {
    const line = node.location.line;
    const nameColumn = lines[line - 1].indexOf(node.name, (node.location.column ?? 1) - 1 + node.keyword.length + 1);
    if (node.name) await textWithQuotes(node.name, line, nameColumn + 1, policy, quotePolicy);
    let current = line;
    const parts: { value: string; line: number; column: number }[] = [];
    for (const description of node.description.split('\n')) {
      if (!description.trim()) continue;
      while (++current <= lines.length) {
        if (lines[current - 1].trimStart().startsWith('#')) continue;
        const pos = lines[current - 1].indexOf(description.trim());
        if (pos >= 0) { parts.push({ value: description.trim(), line: current, column: pos + 1 }); break; }
      }
    }
    const combined = parts.map(part => part.value).join('\n');
    const quoted = [...combined.matchAll(/"(?:\\.|[^"\\])*"/gu)]
      .map(match => ({ start: match.index, end: match.index + match[0].length }));
    let lineStart = 0;
    for (const part of parts) {
      const lineEnd = lineStart + part.value.length;
      let offset = 0;
      for (const span of quoted) {
        const start = Math.max(span.start, lineStart) - lineStart;
        const end = Math.min(span.end, lineEnd) - lineStart;
        if (start >= end) continue;
        await text(part.value.slice(offset, start), part.line, part.column + offset, prosePolicy);
        await text(part.value.slice(start, end), part.line, part.column + start, quotePolicy);
        offset = end;
      }
      await text(part.value.slice(offset), part.line, part.column + offset, prosePolicy);
      lineStart = lineEnd + 1;
    }
  }
  async function row(row: TableRow, policy: ScopedPolicy) {
    for (const cell of row.cells) {
      const line = cell.location.line;
      const mapped = tableCellSource(lines[line - 1], cell);
      await text(mapped.value, line, mapped.column, policy, mapped.positions);
    }
  }
  function ignored(scopes: Scope[], region: Exclusion): boolean {
    return scopes.some(scope => scope.ignored?.has(region));
  }
  async function scenario(node: Scenario | Background, parent: Scope[]) {
    const scopes = 'tags' in node ? [...parent, spellingTags(node.tags, file, reporter, !fixes)] : parent;
    const base = specification(scopes);
    const textPolicy = base;
    await header(node, textPolicy, combine(base, 'prose', config, ...scopes), combine(base, 'quotes', config, ...scopes));
    for (const step of node.steps) {
      const line = step.location.line;
      const pos = lines[line - 1].indexOf(step.text, (step.location.column ?? 1) - 1 + step.keyword.length);
      await textWithQuotes(step.text, line, pos + 1, textPolicy, combine(base, 'quotes', config, ...scopes));
      if (step.dataTable && !ignored(scopes, 'tables')) for (const [index, item] of step.dataTable.rows.entries()) {
        await row(item, stepTableHeader && index === 0 ? combine(base, 'tableHeaders', config, ...scopes) : combine(base, 'dataTables', config, ...scopes));
      }
      if (step.docString && !ignored(scopes, 'docStrings')) {
        const doc = step.docString;
        const language = /^language[= ](.+)$/u.exec(doc.mediaType ?? '');
        const mediaType = doc.mediaType?.toLowerCase();
        const mode = language || !mediaType ? 'text' : config.docStringTypes?.[mediaType] ?? (mediaType === 'json' || mediaType === 'application/json' ? 'json' : 'text');
        if (mode === 'ignore') continue;
        const docPolicy = combine(base, 'docStrings', config, ...scopes);
        if (language) { delete docPolicy.locales; docPolicy.locale = language[1]; }
        for (const [i, content] of doc.content.split('\n').entries()) {
          const sourceLine = doc.location.line + i + 1;
          const raw = lines[sourceLine - 1] ?? '';
          const indent = raw.length - raw.trimStart().length;
          const start = Math.min(indent, (doc.location.column ?? 1) - 1);
          const positions: number[] = [];
          let index = start;
          for (const character of content.split('')) {
            if (raw[index] !== character && raw[index] === '\\' && raw[index + 1] === character) index++;
            positions.push(index - start);
            index++;
          }
          if (mode === 'json') {
            for (const match of content.matchAll(/"(?:\\.|[^"\\])*"/gu)) {
              let decoded = '';
              const decodedPositions: number[] = [];
              const body = match[0].slice(1, -1);
              for (let i = 0; i < body.length;) {
                const offset = i;
                let part = body[i++];
                if (part === '\\' && i < body.length) {
                  part += body[i++];
                  if (part === '\\u') { part += body.slice(i, i + 4); i += 4; }
                  try { part = JSON.parse(`"${part}"`) as string; } catch { continue; }
                }
                decoded += part;
                for (let j = 0; j < part.length; j++) decodedPositions.push(positions[match.index + 1 + offset] ?? match.index + 1 + offset);
              }
              await text(decoded, sourceLine, start + 1, docPolicy, decodedPositions);
            }
          } else if (content) await text(content, sourceLine, start + 1, docPolicy, positions);
        }
      }
    }
    if ('examples' in node) for (const example of node.examples) {
      const exampleScopes = [...scopes, spellingTags(example.tags, file, reporter, !fixes)];
      const exampleBase = specification(exampleScopes);
      await header(example, exampleBase, combine(exampleBase, 'prose', config, ...exampleScopes), combine(exampleBase, 'quotes', config, ...exampleScopes));
      if (example.tableHeader) await row(example.tableHeader, combine(exampleBase, 'tableHeaders', config, ...exampleScopes));
      if (!ignored(exampleScopes, 'examples')) for (const item of example.tableBody ?? []) await row(item, combine(exampleBase, 'examples', config, ...exampleScopes));
    }
  }
  async function rule(node: Rule, parent: Scope[]) {
    const scopes = [...parent, spellingTags(node.tags, file, reporter, !fixes)];
    const base = specification(scopes);
    await header(node, base, combine(base, 'prose', config, ...scopes), combine(base, 'quotes', config, ...scopes));
    for (const child of node.children) {
      if (child.scenario) await scenario(child.scenario, scopes);
      if (child.background) await scenario(child.background, scopes);
    }
  }
  const base = specification([featureScope]);
  await header(feature, base, combine(base, 'prose', config, featureScope), combine(base, 'quotes', config, featureScope));
  for (const child of feature.children) {
    if (child.rule) await rule(child.rule, [featureScope]);
    if (child.scenario) await scenario(child.scenario, [featureScope]);
    if (child.background) await scenario(child.background, [featureScope]);
  }
}
