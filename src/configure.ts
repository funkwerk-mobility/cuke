import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import * as p from '@clack/prompts';
import { isMap, parseDocument, type Node } from 'yaml';
import { lintRules, type LintRule } from './lint.js';
import { resolveConfiguration } from './config.js';
import { configuredLocale, locales, spellingLocale, type Region } from './policies.js';

function selectionFile(): string {
  const xdg = process.env.XDG_CONFIG_HOME;
  return join(xdg && isAbsolute(xdg) ? xdg : join(homedir(), '.config'), 'cuke', 'selection.json');
}

export function rememberedConfiguration(): string | undefined {
  const file = selectionFile();
  if (!existsSync(file)) return undefined;
  const value: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof value !== 'string' || !isAbsolute(value)) throw new Error(`${file}: invalid remembered configuration`);
  return value;
}

export function localConfiguration(): string | undefined {
  return existsSync('.cuke.yml') ? '.cuke.yml' : undefined;
}

function answer<T>(value: T): Exclude<T, symbol> {
  if (p.isCancel(value)) throw new Error('Configuration cancelled.');
  return value as Exclude<T, symbol>;
}

const languages = [
  { value: 'en-US', label: 'English (United States)' },
  { value: 'en-GB', label: 'English (United Kingdom)' },
  { value: 'de-DE', label: 'German' },
  { value: 'fr-FR', label: 'French' },
  { value: 'nb-NO', label: 'Norwegian Bokmål' },
  { value: 'lb-LU', label: 'Luxembourgish' },
];
for (const locale of Object.keys(locales)) {
  if (!languages.some(language => language.value === locale)) languages.push({ value: locale, label: new Intl.DisplayNames(['en'], { type: 'language' }).of(locale) ?? locale });
}
const regions: { value: Region; label: string; name: string }[] = [
  { value: 'prose', label: 'Prose', name: 'Prose' }, { value: 'content', label: 'Content', name: 'Content' },
  { value: 'quotes', label: '> Quoted content', name: 'Quoted content' }, { value: 'tables', label: '> All tables', name: 'All tables' },
  { value: 'dataTables', label: '> > Step data tables', name: 'Step data tables' },
  { value: 'tableHeaders', label: '> Table headers', name: 'Table headers' }, { value: 'examples', label: '> > Examples tables', name: 'Examples tables' },
  { value: 'docStrings', label: '> Docstrings', name: 'Docstrings' },
];

export async function configure(args: string[]): Promise<void> {
  if (args.length === 1 && args[0] === '--help') {
    console.log('Usage: cuke configure [--config <file> | --show | --clear]');
    return;
  }
  if (args.length === 1 && args[0] === '--show') {
    console.log(rememberedConfiguration() ?? 'No configuration selected.');
    return;
  }
  if (args.length === 1 && args[0] === '--clear') {
    rmSync(selectionFile(), { force: true });
    console.log('Cleared the selected configuration.');
    return;
  }
  if (args.length && (args.length !== 2 || args[0] !== '--config' || !args[1] || args[1].startsWith('--'))) {
    throw new Error('Usage: cuke configure [--config <file> | --show | --clear]');
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('cuke configure requires an interactive terminal.');
  p.intro('Configure cuke');
  const previous = rememberedConfiguration();
  const given = args[1] ?? answer(await p.text({ message: 'Configuration file', initialValue: localConfiguration() ?? previous ?? '.cuke.yml', validate: value => value?.trim() ? undefined : 'Enter a path.' }));
  const file = resolve(given.replace(/^(?:~|\$HOME)(?=\/|$)/u, () => homedir()));
  const exists = existsSync(file);
  const current = resolveConfiguration(exists ? file : undefined, undefined);
  const document = parseDocument<Node>(exists ? readFileSync(file, 'utf8') : '', { uniqueKeys: true });
  if (document.contents === null) document.contents = document.createNode({});
  if (document.errors.length || !isMap(document.contents)) throw new Error(`${file}: configuration must be a valid YAML mapping`);
  let changed = !exists;

  const sections = answer(await p.multiselect({ message: 'What would you like to configure?', required: true, options: [
    { value: 'checks', label: 'Default checks' },
    { value: 'tables', label: 'Table headers' }, { value: 'format', label: 'Formatting' },
    { value: 'text', label: 'Text rules' }, { value: 'structure', label: 'Structure rules' },
    { value: 'tags', label: 'Tag rules' }, { value: 'names', label: 'Name rules' },
    { value: 'spell', label: 'Spelling' },
  ] }));
  const editing = (name: string) => sections.some(section => section === name);
  let checks = current.checks;
  if (editing('checks')) checks = answer(await p.multiselect({ message: 'Checks to run by default', required: false,
      options: [{ value: 'format', label: 'Formatting' }, { value: 'lint', label: 'Lint' }, { value: 'spell', label: 'Spelling' }], initialValues: current.checks }));
  if (checks.length !== current.checks.length || checks.some(check => !current.checks.includes(check))) { document.set('checks', checks); changed = true; }
  if (editing('tables')) {
    const stepHeader = answer(await p.confirm({ message: 'Step data tables have a header row?', initialValue: current.stepTableHeader ?? false }));
    if (stepHeader !== (current.stepTableHeader ?? false)) { document.setIn(['tables', 'stepHeader'], stepHeader); changed = true; }
  }
  if (editing('format')) {
    const tags = answer(await p.select({ message: 'Tag layout', options: [
      { value: 'preserve', label: 'Keep line breaks' },
      { value: 'one-per-line', label: 'One tag per line' },
      { value: 'single-line', label: 'Combine tags on one line where possible' },
    ], initialValue: current.tagLayout ?? 'preserve' }));
    if (tags !== (current.tagLayout ?? 'preserve')) { document.setIn(['format', 'tags'], tags); changed = true; }
    const positive = (value: string | undefined) => value && /^[1-9]\d*$/u.test(value) && Number.isSafeInteger(Number(value)) ? undefined : 'Enter a positive integer.';
    const width = Number(answer(await p.text({ message: 'Line width', initialValue: String(current.printWidth ?? 120), validate: positive })));
    if (width !== (current.printWidth ?? 120)) { document.setIn(['format', 'printWidth'], width); changed = true; }
    const indent = Number(answer(await p.text({ message: 'Indentation width', initialValue: String(current.tabWidth ?? 2), validate: positive })));
    if (indent !== (current.tabWidth ?? 2)) { document.setIn(['format', 'tabWidth'], indent); changed = true; }
    const useTabs = answer(await p.confirm({ message: 'Use tabs for indentation?', initialValue: current.useTabs ?? false }));
    if (useTabs !== (current.useTabs ?? false)) { document.setIn(['format', 'useTabs'], useTabs); changed = true; }
  }
  if (['text', 'structure', 'tags', 'names'].some(editing)) {
    const rules = Object.entries(lintRules) as [LintRule, (typeof lintRules)[LintRule]][];
    const nameOptions: { value: LintRule; label: string }[] = [
      { value: 'feature-name', label: 'Require Feature names' },
      { value: 'scenario-name', label: 'Require Scenario names' },
      { value: 'examples-name', label: 'Require Examples names' },
      { value: 'feature-filename', label: 'Match Feature names to filenames, when present' },
      { value: 'duplicate-scenario-name', label: 'Disallow duplicate Scenario names, when present' },
      { value: 'name-capitalization', label: 'Check capitalization, when a name is present' },
    ];
    const selected = rules.filter(([name, rule]) => (current.lint?.rules?.[name] ?? rule.defaultSeverity) !== 'off').map(([name]) => name);
    const examplesLabel = (current.lint?.minimumExampleRows ?? 2) === 2 ? 'Outlines with no more than one example' : `Outlines with fewer than ${current.lint?.minimumExampleRows} examples`;
    const groups: { label: string; names: readonly LintRule[] }[] = [
      { label: 'Text rules', names: ['comment', 'unterminated-quote', 'keyword-in-prose', 'step-period'] },
      { label: 'Structure rules', names: ['empty-feature', 'empty-background', 'background-only-scenario', 'scenario-size', 'empty-scenario', 'feature-description',
        'step-flow', 'initial-conjunction', 'missing-when', 'missing-then', 'single-when', 'use-conjunction', 'background-given', 'use-background',
        'examples-table', 'outline-examples', 'minimum-examples', 'unused-example-variable'] },
      { label: 'Tag rules', names: ['duplicate-tag', 'superfluous-tag', 'homogeneous-tag', 'spelling-option'] },
      { label: 'Name rules', names: nameOptions.map(option => option.value) },
    ];
    const enabled: LintRule[] = [...selected];
    const warningRules: LintRule[] = selected.filter(name => (current.lint?.rules?.[name] ?? lintRules[name].defaultSeverity) === 'warning');
    const sectionNames = ['text', 'structure', 'tags', 'names'];
    for (const [index, group] of groups.entries()) {
      if (!editing(sectionNames[index])) continue;
      for (const name of group.names) {
        const enabledIndex = enabled.indexOf(name);
        if (enabledIndex >= 0) enabled.splice(enabledIndex, 1);
        const warningIndex = warningRules.indexOf(name);
        if (warningIndex >= 0) warningRules.splice(warningIndex, 1);
      }
      const options = group.names.map(value => ({ value, label: nameOptions.find(option => option.value === value)?.label ?? (value === 'minimum-examples' ? examplesLabel : lintRules[value].label) }));
      const chosen = answer(await p.multiselect<string>({ message: group.label, required: false,
        options, initialValues: selected.filter(name => group.names.includes(name)),
      })) as LintRule[];
      enabled.push(...chosen);
      if (chosen.length) {
        const warnings = answer(await p.multiselect<string>({ message: `${group.label}: select warnings (instead of errors)`, required: false,
          options: options.filter(option => chosen.includes(option.value)),
          initialValues: chosen.filter(name => (current.lint?.rules?.[name] ?? lintRules[name].defaultSeverity) === 'warning'),
        }));
        warningRules.push(...warnings as LintRule[]);
      }
    }
    for (const [name, rule] of rules) {
      const currentSeverity = current.lint?.rules?.[name] ?? rule.defaultSeverity;
      const severity = !enabled.includes(name) ? 'off' : warningRules.includes(name) ? 'warning' : 'error';
      if (severity !== currentSeverity) { document.setIn(['lint', 'rules', name], severity); changed = true; }
    }
    const positive = (value: string | undefined) => value && /^[1-9]\d*$/u.test(value) && Number.isSafeInteger(Number(value)) ? undefined : 'Enter a positive integer.';
    async function numberSetting(key: 'minimumExampleRows' | 'maxScenarioSteps' | 'maxBackgroundSteps', message: string, fallback: number): Promise<void> {
      const previous = current.lint?.[key] ?? fallback;
      const value = Number(answer(await p.text({ message, initialValue: String(previous), validate: positive })));
      if (value !== previous) { document.setIn(['lint', key], value); changed = true; }
    }
    if (editing('structure') && enabled.includes('scenario-size')) {
      await numberSetting('maxScenarioSteps', 'Maximum steps in a Scenario', 15);
      await numberSetting('maxBackgroundSteps', 'Maximum steps in a Background', 15);
    }
    if (editing('structure') && enabled.includes('minimum-examples')) await numberSetting('minimumExampleRows', 'Minimum Examples rows per Scenario Outline', 2);
    if (editing('names') && enabled.includes('name-capitalization')) {
      const currentCase = current.lint?.nameCapitalization ?? 'upper';
      const value = answer(await p.select({ message: 'Titles begin with', initialValue: currentCase,
        options: [{ value: 'upper', label: 'Uppercase letter' }, { value: 'lower', label: 'Lowercase letter' }],
      }));
      if (value !== currentCase) { document.setIn(['lint', 'nameCapitalization'], value); changed = true; }
    }
    if (editing('names') && enabled.includes('feature-filename')) {
      const currentNormalization = current.lint?.filenameNormalization ?? 'kebab-case';
      const value = answer(await p.select({ message: 'Feature title and filename normalization', initialValue: currentNormalization,
        options: [{ value: 'kebab-case', label: 'Lowercase with hyphens' }, { value: 'snake_case', label: 'Lowercase with underscores' }, { value: 'exact', label: 'Exact match' }],
      }));
      if (value !== currentNormalization) { document.setIn(['lint', 'filenameNormalization'], value); changed = true; }
    }

  }
  if (editing('spell')) {
    const initialDictionary = current.dictionary ? relative(process.cwd(), current.dictionary) || '.' : 'spellchecker';
    const dictionary = answer(await p.text({ message: 'Custom dictionary path (relative to the working directory)', initialValue: initialDictionary }));
    if ((!current.dictionary && dictionary) || (current.dictionary && (!dictionary || resolve(dictionary) !== current.dictionary))) {
      if (dictionary) document.set('dictionary', relative(dirname(file), resolve(dictionary)) || '.'); else document.delete('dictionary');
      changed = true;
    }
    const currentLocale = spellingLocale(current.spell?.specification?.en ?? current.spell?.dialects?.en ?? 'en-US');
    const locale = answer(await p.select({ message: 'Specification language for English features', options: languages.filter(language => language.value.startsWith('en-')), initialValue: currentLocale }));
    if (locale !== currentLocale) { document.setIn(['spell', 'specification', 'en'], locale); changed = true; }

    const initialRegions = regions.filter(({ value }) => document.hasIn(['spell', value, 'locale']) || document.hasIn(['spell', value, 'locales'])).map(({ value }) => value);
    const selected = answer(await p.multiselect({ message: 'Which spelling language overrides do you want to configure?', options: regions, initialValues: initialRegions, required: false }));
    for (const { value: region, name } of regions) {
      const policy = current.spell?.[region];
      const existing = (policy?.locales ?? (policy?.locale ? [policy.locale] : [])).map(value => configuredLocale(value, current.spell ?? {}));
      if (selected.includes(region)) {
        const chosen = answer(await p.multiselect({ message: `${name}: languages`, options: languages, initialValues: existing.length ? existing : [locale], required: true }));
        if (chosen.join(',') !== existing.join(',')) {
          if (document.hasIn(['spell', region, 'locale'])) document.deleteIn(['spell', region, 'locale']);
          document.setIn(['spell', region, 'locales'], chosen); changed = true;
        }
      } else if (initialRegions.includes(region)) {
        if (document.hasIn(['spell', region, 'locale'])) document.deleteIn(['spell', region, 'locale']);
        if (document.hasIn(['spell', region, 'locales'])) document.deleteIn(['spell', region, 'locales']);
        changed = true;
      }
    }
  }
  if (changed) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, document.toString());
  }
  const selection = selectionFile();
  mkdirSync(dirname(selection), { recursive: true });
  writeFileSync(selection, `${JSON.stringify(file)}\n`);
  p.outro(changed ? `Saved and selected configuration: ${given}` : `Selected configuration: ${given}`);
}
