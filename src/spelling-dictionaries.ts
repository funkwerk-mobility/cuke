import { createRequire } from 'node:module';
import { readFileSync, statSync, existsSync, readdirSync } from 'node:fs';
import { dialects } from '@cucumber/gherkin';
import { basename, dirname, extname, join } from 'node:path';
import { getDictionary, validateText } from 'cspell-lib';
import { configuredLocale, locales, type Policy, type SpellConfig } from './policies.js';

const require = createRequire(import.meta.url);

const hunspellDictionaries = new Map<string, Promise<import('nspell')>>();
function loadHunspell(packageName: string): Promise<import('nspell')> {
  let result = hunspellDictionaries.get(packageName);
  if (!result) {
    result = Promise.all([import('nspell'), import(packageName)]).then(([nspell, dictionary]) =>
      nspell.default(Buffer.from(dictionary.default.aff), Buffer.from(dictionary.default.dic)));
    hunspellDictionaries.set(packageName, result);
  }
  return result;
}

function isLanguageDictionary(name: string): boolean {
  const lower = name.toLowerCase();
  return ['english', 'german', 'british', 'american', 'british-english', 'american-english'].includes(lower)
    || Object.keys(dialects).some(dialect => dialect.toLowerCase() === lower)
    || Object.entries(locales).some(([locale, info]) => locale.toLowerCase() === lower || info.short === lower)
    || /^[a-z]{2,3}[-_](?:[a-z]{2}|[0-9]{3})$/iu.test(name);
}

function localeDictionaryNames(locale: string): string[] {
  const short = locales[locale].short;
  return [locale, ...(short ? [short] : []), ...(locale === 'nb-NO' ? ['no'] : [])];
}

function readWords(path: string): string[] {
  return readFileSync(path, 'utf8').split(/\r?\n/u).map(line => line.trim())
    .filter(line => line && !line.startsWith('#'));
}

export class SpellingDictionaries {
  private cache = new Map<string, { settings: Parameters<typeof getDictionary>[0]; dictionary: Awaited<ReturnType<typeof getDictionary>> }>();
  private directoryStat: ReturnType<typeof statSync> | undefined;
  private sharedFiles: string[];
  constructor(private dictionaryDir: string | undefined, private config: SpellConfig) {
    this.directoryStat = dictionaryDir ? statSync(dictionaryDir) : undefined;
    this.sharedFiles = dictionaryDir && this.directoryStat?.isDirectory()
      ? readdirSync(dictionaryDir, { withFileTypes: true })
        .filter(item => (item.isFile() || item.isSymbolicLink()) && item.name.endsWith('.dic') && !isLanguageDictionary(item.name.slice(0, -4)))
        .map(item => item.name).sort()
      : [];
  }
  destination(locale: string): string | undefined {
    const name = `${locales[locale].short ?? locale}.dic`;
    return this.dictionaryDir && this.directoryStat?.isDirectory() ? join(this.dictionaryDir, name) : this.dictionaryDir;
  }
  async check(value: string, policy: Policy, defaultLocale: string): Promise<{ offset: number; word: string; forbidden: boolean }[]> {
    const { config, dictionaryDir, cache, directoryStat, sharedFiles } = this;
    const selectedLocales = (policy.locales ?? [policy.locale ?? defaultLocale]).map(locale => configuredLocale(locale, config));
    const key = JSON.stringify(selectedLocales);
    let entry = cache.get(key);
    if (!entry) {
      const definitions = selectedLocales.filter(locale => !locales[locale].hunspell).map(locale => {
        const info = locales[locale];
        return { name: locale, path: join(dirname(require.resolve(info.package)), info.file) };
      });
      const words: string[] = [];
      if (dictionaryDir && directoryStat?.isDirectory()) {
        for (const locale of selectedLocales) {
          for (const name of localeDictionaryNames(locale)) {
            const wordFile = join(dictionaryDir, `${name}.dic`);
            if (existsSync(wordFile)) words.push(...readWords(wordFile));
          }
        }
        for (const sharedFile of sharedFiles) words.push(...readWords(join(dictionaryDir, sharedFile)));
      } else {
        if (dictionaryDir) {
          const name = basename(dictionaryDir, extname(dictionaryDir));
          if (!isLanguageDictionary(name) || selectedLocales.some(locale => localeDictionaryNames(locale).some(candidate => candidate.toLowerCase() === name.toLowerCase()))) {
            words.push(...readWords(dictionaryDir));
          }
        }
      }
      const settings = { dictionaryDefinitions: definitions, dictionaries: selectedLocales.filter(locale => !locales[locale].hunspell), minWordLength: 2, words: words.filter(word => !word.startsWith('!')), flagWords: words.filter(word => word.startsWith('!')).map(word => word.slice(1)) };
      entry = { settings, dictionary: await getDictionary(settings) };
      cache.set(key, entry);
    }
    const normalized = value.replace(/’/gu, "'");
    const hunspell = await Promise.all(selectedLocales.filter(locale => locales[locale].hunspell).map(locale => loadHunspell(locales[locale].package)));
    const acceptedByHunspell = (word: string) => hunspell.some(dictionary => dictionary.correct(word));
    let invalid = [...normalized.matchAll(/[\p{L}\p{M}]+(?:'[\p{L}\p{M}]+)+/gu)].filter(match => !entry!.dictionary.has(match[0]) && !acceptedByHunspell(match[0]));
    let issues = await validateText(normalized, entry.settings);
    if (selectedLocales.length > 1 && issues.some(issue => issue.isFlagged)) {
      const accepted = await Promise.all(issues.map(async issue => issue.isFlagged && (await Promise.all(
        selectedLocales.map(locale => this.check(issue.text, { locale }, defaultLocale)),
      )).some(findings => findings.length === 0)));
      const acceptedContractions = await Promise.all(invalid.map(async match => {
        if (!issues.some(issue => issue.isFlagged && issue.offset >= match.index && issue.offset < match.index + match[0].length)) return false;
        return (await Promise.all(selectedLocales.map(locale => this.check(match[0], { locale }, defaultLocale))))
          .some(findings => findings.length === 0);
      }));
      invalid = invalid.filter((_, index) => !acceptedContractions[index]);
      issues = issues.filter((_, index) => !accepted[index]);
    }
    const result = invalid.map(match => ({ offset: match.index, word: value.slice(match.index, match.index + match[0].length), forbidden: issues.some(issue => issue.isFlagged && issue.offset >= match.index && issue.offset < match.index + match[0].length) }));
    for (const issue of issues) {
      if (invalid.some(match => issue.offset >= match.index && issue.offset < match.index + match[0].length)) continue;
      if (!issue.isFlagged && acceptedByHunspell(issue.text)) continue;
      result.push({ offset: issue.offset, word: value.slice(issue.offset, issue.offset + issue.text.length), forbidden: !!issue.isFlagged });
    }
    return result;
  }
}
