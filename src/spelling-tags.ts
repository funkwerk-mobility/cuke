import type { Tag } from '@cucumber/messages';
import { spellingLocale, type Policy, type Region } from './policies.js';

export type Exclusion = 'tables' | 'examples' | 'docStrings';
export type Scope = Partial<Record<Region, Policy>> & { ignored?: Set<Exclusion>; all?: Policy; specificationLocale?: string; stepHeader?: boolean };
export function tagPolicy(tags: readonly Tag[], invalid: (tag: Tag, message: string, reason: string) => void, feature = false): Scope {
  const reject = (tag: Tag, reason: string, message: string) => invalid(tag, message, reason);
  const result: Scope = {};
  for (const tag of tags) {
    if (tag.name.startsWith('@step-data-table-header')) {
      const match = /^@step-data-table-header=(true|false)$/u.exec(tag.name);
      if (!match || !feature) reject(tag, 'invalid-step-table-header', 'step data table header must be true or false on a Feature');
      else result.stepHeader = match[1] === 'true';
      continue;
    }
    if (tag.name.startsWith('@spell=')) {
      if (tag.name === '@spell=off') result.all = { off: true };
      else reject(tag, 'invalid-option', 'invalid spelling option');
      continue;
    }
    if (tag.name.startsWith('@spell.specification')) {
      const match = /^@spell\.specification=(.+)$/u.exec(tag.name);
      try {
        if (!match) throw new Error('missing language');
        spellingLocale(match[1]);
        result.specificationLocale = match[1];
      } catch { reject(tag, 'invalid-specification-language', 'invalid specification language'); }
      continue;
    }
    if (tag.name.startsWith('@spell.')) {
      const match = /^@spell\.(prose|content|quotes|tables|data-tables|tables\.headers|examples|docstrings)=(.*)$/u.exec(tag.name);
      if (!match) { reject(tag, 'unknown-option', 'unknown spelling option'); continue; }
      const names: Record<string, Region> = { prose: 'prose', content: 'content', quotes: 'quotes', tables: 'tables', 'data-tables': 'dataTables', 'tables.headers': 'tableHeaders', examples: 'examples', docstrings: 'docStrings' };
      const region = names[match[1]];
      if (match[2] === 'off') { result[region] = { off: true }; continue; }
      const values = match[2].split(',');
      try {
        if (values.some(value => !value)) throw new Error('invalid locale list');
        values.forEach(spellingLocale);
        result[region] = { locales: values };
      } catch { reject(tag, 'invalid-locales', 'invalid spelling locales'); }
      continue;
    }
    if (tag.name.startsWith('@spellchecker-ignore')) {
      const match = /^@spellchecker-ignore=(.+)$/u.exec(tag.name);
      const ignored = match?.[1].split(',') ?? [];
      if (!ignored.length || ignored.some(item => !['tables', 'examples', 'docStrings'].includes(item))) {
        reject(tag, 'invalid-exclusion', 'invalid spelling exclusion');
      } else {
        result.ignored ??= new Set();
        for (const item of ignored) result.ignored.add(item as Exclusion);
      }
      continue;
    }
    if (tag.name.startsWith('@spellchecker-language')) {
      const match = /^@spellchecker-language=(.+)$/u.exec(tag.name);
      try {
        if (!match) throw new Error('missing language');
        spellingLocale(match[1]);
        result.examples = { locale: match[1] };
        result.docStrings = { locale: match[1] };
      } catch {
        reject(tag, 'invalid-language', 'invalid spelling language');
      }
      continue;
    }
    if (tag.name.startsWith('@spellchecker')) {
      reject(tag, 'unknown-option', 'unknown spelling option');
      continue;
    }
    if (tag.name === '@spell-text' || tag.name.startsWith('@spell-text=')) {
      reject(tag, 'unsupported-option', 'unsupported spelling option');
      continue;
    }
    const match = /^@spell-(prose|content|quotes|tables|dataTables|examples|docStrings)=(.*)$/u.exec(tag.name);
    if (match) {
      const region = match[1] as Region;
      const values = match[2].split(',');
      try {
        if (values.some(value => !value)) throw new Error('invalid locale list');
        values.forEach(spellingLocale);
        result[region] = { locales: values };
      } catch {
        reject(tag, 'invalid-locales', 'invalid spelling locales');
      }
    } else if (tag.name === '@spell') reject(tag, 'unknown-option', 'unknown spelling option');
  }
  return result;
}

