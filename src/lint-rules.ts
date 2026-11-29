import type { RestrictedPattern } from './patterns.js';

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

