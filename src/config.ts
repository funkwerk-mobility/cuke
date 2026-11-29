import { DetailedError } from './diagnostics.js';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parse } from 'yaml';
import { mergeSpelling, parseSpelling, type SpellConfig } from './policies.js';

import { validatePatterns } from './patterns.js';
import { lintRules, type LintConfig } from './lint.js';
import type { TagLayout } from './format.js';

export type Check = 'spell' | 'format' | 'lint';
export type Configuration = { checks: Check[]; lint?: LintConfig; dictionary?: string; spell?: SpellConfig; diagnosticLimit?: number; stepTableHeader?: boolean; tagLayout?: TagLayout; printWidth?: number; tabWidth?: number; useTabs?: boolean };

function checks(value: unknown, source: string): Check[] {
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) {
    throw new Error(`${source}: checks must be a list of check names`);
  }
  for (const name of value) {
    if (name !== 'spell' && name !== 'format' && name !== 'lint') throw new Error(`${source}: unknown or unavailable check: ${name}`);
  }
  return value as Check[];
}

export function resolveConfiguration(path: string | undefined, only: string[] | undefined): Configuration {
  const active = new Set<string>();
  function load(file: string): Configuration {
    let canonical: string;
    let text: string;
    try {
      canonical = realpathSync(file);
      text = readFileSync(canonical, 'utf8');
    } catch (error) {
      throw new DetailedError(`${file}: ${error instanceof Error ? error.message : String(error)}`, { reason: 'configuration-read', configFile: file, systemCode: (error as NodeJS.ErrnoException)?.code });
    }
    if (active.has(canonical)) throw new Error(`${file}: circular configuration extends`);
    active.add(canonical);
    try {
      let parsed: unknown;
      try { parsed = parse(text, { uniqueKeys: true }); }
      catch (error) { throw new DetailedError(`${file}: invalid YAML: ${error instanceof Error ? error.message : String(error)}`, { reason: 'invalid-yaml', configFile: file }); }
      if (parsed === null) parsed = {};
      if (typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(`${file}: configuration must be a mapping`);
      const config = parsed as Record<string, unknown>;
      for (const key of Object.keys(config)) {
        if (key !== 'checks' && key !== 'extends' && key !== 'dictionary' && key !== 'spell' && key !== 'diagnostics' && key !== 'tables' && key !== 'format' && key !== 'lint') throw new DetailedError(`${file}: unknown setting: ${key}`, { reason: 'unknown-setting', configFile: file, setting: key });
      }
      if (config.extends !== undefined && (typeof config.extends !== 'string' || !config.extends)) {
        throw new Error(`${file}: extends must be a path`);
      }
      if (config.dictionary !== undefined && (typeof config.dictionary !== 'string' || !config.dictionary)) {
        throw new Error(`${file}: dictionary must be a path`);
      }
      if (config.lint !== undefined) {
        const lint = config.lint;
        if (!lint || typeof lint !== 'object' || Array.isArray(lint)) throw new Error(`${file}: lint must be a mapping`);
        const settings = lint as Record<string, unknown>;
        for (const key of Object.keys(settings)) if (!['rules', 'commentExceptions', 'minimumExampleRows', 'maxScenarioSteps', 'maxBackgroundSteps', 'nameCapitalization', 'filenameNormalization', 'restrictedTags', 'obsoleteTags', 'tagConventions', 'quotation', 'patterns'].includes(key)) throw new DetailedError(`${file}: unknown lint setting: ${key}`, { reason: 'unknown-setting', configFile: file, setting: `lint.${key}` });
        if (settings.rules !== undefined) {
          if (!settings.rules || typeof settings.rules !== 'object' || Array.isArray(settings.rules)) throw new Error(`${file}: lint.rules must be a mapping`);
          for (const [rule, severity] of Object.entries(settings.rules)) {
            if (!Object.hasOwn(lintRules, rule)) throw new DetailedError(`${file}: unknown lint rule: ${rule}`, { reason: 'unknown-setting', configFile: file, setting: `lint.rules.${rule}` });
            if (!['off', 'warning', 'error'].includes(String(severity))) throw new DetailedError(`${file}: invalid severity for lint rule ${rule}`, { reason: 'invalid-setting', configFile: file, setting: `lint.rules.${rule}`, constraint: 'severity', value: severity });
          }
        }
        for (const key of ['maxScenarioSteps', 'maxBackgroundSteps']) {
          const value = settings[key];
          if (value !== undefined && (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1)) throw new Error(`${file}: lint.${key} must be a positive integer`);
        }
        if (settings.minimumExampleRows !== undefined && (typeof settings.minimumExampleRows !== 'number' || !Number.isSafeInteger(settings.minimumExampleRows) || settings.minimumExampleRows < 1)) throw new Error(`${file}: lint.minimumExampleRows must be a positive integer`);
        if (settings.nameCapitalization !== undefined && !['upper', 'lower'].includes(String(settings.nameCapitalization))) throw new Error(`${file}: invalid lint.nameCapitalization`);
        if (settings.filenameNormalization !== undefined && !['exact', 'kebab-case', 'snake_case'].includes(String(settings.filenameNormalization))) throw new Error(`${file}: invalid lint.filenameNormalization`);
        if (settings.patterns !== undefined) validatePatterns(settings.patterns, file);
        if (settings.quotation !== undefined) {
          const quotation = settings.quotation;
          if (!quotation || typeof quotation !== 'object' || Array.isArray(quotation)) throw new Error(`${file}: lint.quotation must be a mapping`);
          const value = quotation as Record<string, unknown>;
          if (Object.keys(value).some(key => !['disallowed', 'expected'].includes(key))) throw new Error(`${file}: unknown lint.quotation setting`);
          const validPair = (pair: unknown) => !!pair && typeof pair === 'object' && !Array.isArray(pair) && Object.keys(pair).every(key => ['start', 'end'].includes(key)) && typeof (pair as Record<string, unknown>).start === 'string' && !!(pair as Record<string, unknown>).start && typeof (pair as Record<string, unknown>).end === 'string' && !!(pair as Record<string, unknown>).end;
          if (value.expected !== undefined && !validPair(value.expected)) throw new Error(`${file}: lint.quotation.expected must have nonempty start and end strings`);
          if (value.disallowed !== undefined && (!Array.isArray(value.disallowed) || value.disallowed.some(pair => !validPair(pair)))) throw new Error(`${file}: lint.quotation.disallowed must be a list of quote pairs`);
        }
        if (settings.tagConventions !== undefined) {
          if (!Array.isArray(settings.tagConventions)) throw new Error(`${file}: lint.tagConventions must be a list`);
          for (const entry of settings.tagConventions) {
            if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error(`${file}: each tag convention must be a mapping`);
            const convention = entry as Record<string, unknown>;
            if (Object.keys(convention).some(key => !['tag', 'equals', 'parentheses', 'value', 'requires'].includes(key)) || typeof convention.tag !== 'string' || !/^@[^\s=()]+$/u.test(convention.tag)) throw new Error(`${file}: invalid tag convention`);
            for (const key of ['equals', 'parentheses']) if (convention[key] !== undefined && !['required', 'prohibited'].includes(String(convention[key]))) throw new Error(`${file}: invalid tag convention ${key}`);
            if (convention.equals === 'required' && convention.parentheses === 'required') throw new Error(`${file}: tag convention cannot require both forms`);
            for (const key of ['value', 'requires']) if (convention[key] !== undefined) {
              if (typeof convention[key] !== 'string' || !convention[key]) throw new Error(`${file}: tag convention ${key} must be a regular expression`);
              try { new RegExp(convention[key], 'u'); } catch { throw new Error(`${file}: invalid tag convention ${key} regular expression`); }
            }
          }
        }
        for (const key of ['restrictedTags', 'obsoleteTags']) {
          const tags = settings[key];
          if (tags !== undefined && (!Array.isArray(tags) || tags.some(tag => typeof tag !== 'string' || !tag.startsWith('@')))) throw new Error(`${file}: lint.${key} must be a list of tags starting with @`);
        }
        if (settings.commentExceptions !== undefined) {
          if (!Array.isArray(settings.commentExceptions) || settings.commentExceptions.some(pattern => typeof pattern !== 'string')) throw new Error(`${file}: lint.commentExceptions must be a list of regular expressions`);
          try { for (const pattern of settings.commentExceptions) new RegExp(pattern, 'u'); } catch { throw new Error(`${file}: invalid lint.commentExceptions regular expression`); }
        }
      }
      if (config.format !== undefined) {
        const format = config.format;
        if (!format || typeof format !== 'object' || Array.isArray(format)) throw new Error(`${file}: format must be a mapping`);
        const value = format as Record<string, unknown>;
        for (const key of Object.keys(value)) if (!['tags', 'printWidth', 'tabWidth', 'useTabs'].includes(key)) throw new Error(`${file}: unknown format setting: ${key}`);
        if (value.tags !== undefined && !['preserve', 'one-per-line', 'single-line'].includes(String(value.tags))) throw new Error(`${file}: invalid format.tags`);
        for (const key of ['printWidth', 'tabWidth']) if (value[key] !== undefined && (typeof value[key] !== 'number' || !Number.isSafeInteger(value[key]) || (value[key] as number) < 1)) throw new Error(`${file}: format.${key} must be a positive integer`);
        if (value.useTabs !== undefined && typeof value.useTabs !== 'boolean') throw new Error(`${file}: format.useTabs must be a boolean`);
      }
      if (config.tables !== undefined) {
        const tables = config.tables;
        if (!tables || typeof tables !== 'object' || Array.isArray(tables) || Object.keys(tables).some(key => key !== 'stepHeader') || (Object.hasOwn(tables, 'stepHeader') && typeof (tables as Record<string, unknown>).stepHeader !== 'boolean')) throw new Error(`${file}: tables.stepHeader must be a boolean`);
      }
      if (config.diagnostics !== undefined) {
        const diagnostics = config.diagnostics;
        if (!diagnostics || typeof diagnostics !== 'object' || Array.isArray(diagnostics) || Object.keys(diagnostics).some(key => key !== 'limit')) throw new Error(`${file}: diagnostics must be a mapping with a limit`);
        const limit = (diagnostics as Record<string, unknown>).limit;
        if (limit !== undefined && (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 0)) throw new DetailedError(`${file}: diagnostics.limit must be a nonnegative integer`, { reason: 'invalid-setting', configFile: file, setting: 'diagnostics.limit', constraint: 'nonnegative-integer', value: limit });
      }
      const inherited: Configuration = config.extends === undefined ? { checks: ['spell'] } : load(resolve(dirname(file), config.extends as string));
      return {
        lint: { ...inherited.lint, ...(config.lint as LintConfig | undefined), quotation: { ...inherited.lint?.quotation, ...(config.lint as LintConfig | undefined)?.quotation }, rules: { ...inherited.lint?.rules, ...(config.lint as LintConfig | undefined)?.rules }, commentExceptions: (config.lint as LintConfig | undefined)?.commentExceptions ?? inherited.lint?.commentExceptions, minimumExampleRows: (config.lint as LintConfig | undefined)?.minimumExampleRows ?? inherited.lint?.minimumExampleRows },
        checks: config.checks === undefined ? inherited.checks : checks(config.checks, file),
        dictionary: config.dictionary === undefined ? inherited.dictionary : resolve(dirname(file), config.dictionary as string),
        spell: mergeSpelling(inherited.spell, config.spell === undefined ? undefined : parseSpelling(config.spell, file)),
        diagnosticLimit: (config.diagnostics as { limit?: number } | undefined)?.limit ?? inherited.diagnosticLimit,
        printWidth: (config.format as { printWidth?: number } | undefined)?.printWidth ?? inherited.printWidth,
        tabWidth: (config.format as { tabWidth?: number } | undefined)?.tabWidth ?? inherited.tabWidth,
        useTabs: (config.format as { useTabs?: boolean } | undefined)?.useTabs ?? inherited.useTabs,
        tagLayout: (config.format as { tags?: TagLayout } | undefined)?.tags ?? inherited.tagLayout,
        stepTableHeader: (config.tables as { stepHeader?: boolean } | undefined)?.stepHeader ?? inherited.stepTableHeader,
      };
    } catch (error) {
      if (error instanceof DetailedError) throw error;
      throw new DetailedError(error instanceof Error ? error.message : String(error), { reason: 'invalid-configuration', configFile: file });
    } finally { active.delete(canonical); }
  }
  const configured: Configuration = path === undefined ? { checks: ['spell'] } : load(resolve(path));
  return { ...configured, checks: only === undefined ? configured.checks : checks(only, 'command') };
}

/** Read the formatting settings shared with Prettier when no Cuke configuration is selected. */
export function prettierFallback(): Pick<Configuration, 'printWidth' | 'tabWidth' | 'useTabs' | 'tagLayout'> {
  const file = '.prettierrc.yml';
  if (!existsSync(file)) return {};
  let value: unknown;
  try { value = parse(readFileSync(file, 'utf8'), { uniqueKeys: true }); }
  catch (error) { throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`); }
  if (value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error(`${file}: configuration must be a mapping`);
  const settings = value as Record<string, unknown>;
  for (const key of ['printWidth', 'tabWidth']) {
    const setting = settings[key];
    if (setting !== undefined && (typeof setting !== 'number' || !Number.isSafeInteger(setting) || setting < 1)) throw new Error(`${file}: ${key} must be a positive integer`);
  }
  if (settings.useTabs !== undefined && typeof settings.useTabs !== 'boolean') throw new Error(`${file}: useTabs must be a boolean`);
  return { printWidth: settings.printWidth as number | undefined, tabWidth: settings.tabWidth as number | undefined, useTabs: settings.useTabs as boolean | undefined, tagLayout: 'preserve' };
}
