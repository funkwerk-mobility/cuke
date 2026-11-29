import type { GherkinDocument } from '@cucumber/messages';
import type { Reporter } from './diagnostics.js';
import { lintRules, type LintConfig, type LintRule } from './lint-rules.js';
import { tagPolicy } from './spelling-tags.js';

export function checkTags(document: GherkinDocument, path: string, reporter: Reporter, config?: LintConfig, spellEnabled = false): Set<number> {
  const tagSeverity = config?.rules?.['spelling-option'] ?? lintRules['spelling-option'].defaultSeverity;
  function validateTags(tags: readonly import('@cucumber/messages').Tag[], feature = false): void {
    if (!spellEnabled && tagSeverity === 'off') return;
    tagPolicy(tags, (tag, message, reason) => reporter.report({ category: spellEnabled ? 'spell' : 'lint', path, ...tag.location, rule: 'spelling-option', severity: spellEnabled ? 'error' : tagSeverity as 'warning' | 'error', message: `${message}: ${tag.name}`, tag: tag.name, reason }), feature);
  }
  type Tagged = { tags: readonly import('@cucumber/messages').Tag[] };
  type TagScope = { node: Tagged; ancestors: Tagged[]; siblings?: Tagged[]; feature?: boolean };
  const scopes: TagScope[] = [];
  if (document.feature) {
    const feature = document.feature;
    function scenario(node: import('@cucumber/messages').Scenario, ancestors: Tagged[]): void {
      scopes.push({ node, ancestors, siblings: [...node.examples] });
      for (const example of node.examples) scopes.push({ node: example, ancestors: [...ancestors, node] });
    }
    const children = feature.children.flatMap<Tagged>(child => child.scenario ? [child.scenario] : child.rule ? [child.rule] : []);
    scopes.push({ node: feature, ancestors: [], siblings: children, feature: true });
    for (const child of feature.children) {
      if (child.scenario) scenario(child.scenario, [feature]);
      if (child.rule) {
        const rule = child.rule;
        const scenarios = rule.children.flatMap(item => item.scenario ? [item.scenario] : []);
        scopes.push({ node: rule, ancestors: [feature], siblings: scenarios });
        for (const nested of scenarios) scenario(nested, [feature, rule]);
      }
    }
  }
  for (const scope of scopes) validateTags(scope.node.tags, scope.feature);
  function checkNodeTags(node: Tagged, inherited: Set<string>): Set<string> {
    const local = new Set<string>();
    const available = new Set([...inherited, ...node.tags.map(tag => tag.name)]);
    for (const tag of node.tags) {
      function finding(rule: LintRule, message: string, details?: { tag?: string; expected?: string; equals?: string; parentheses?: string; valuePattern?: string }): void {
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
          finding('tag-form', `Tag ${tag.name}: expected ${expected}`, { tag: tag.name, expected, ...(convention.equals ? { equals: convention.equals } : {}), ...(convention.parentheses ? { parentheses: convention.parentheses } : {}), ...(convention.value !== undefined ? { valuePattern: convention.value } : {}) });
        }
        if (convention.requires && ![...available].some(name => name !== tag.name && new RegExp(convention.requires!, 'u').test(name))) finding('tag-dependency', `Tag ${tag.name} requires a tag matching ${convention.requires}`, { tag: tag.name, expected: convention.requires });
      }
      if (local.has(tag.name)) finding('duplicate-tag', `Duplicate tag: ${tag.name}`, { tag: tag.name });
      if (inherited.has(tag.name)) finding('superfluous-tag', `Tag already inherited: ${tag.name}`, { tag: tag.name });
      if (config?.restrictedTags?.includes(tag.name)) finding('restricted-tag', `Restricted tag: ${tag.name}`, { tag: tag.name });
      if (config?.obsoleteTags?.includes(tag.name)) finding('obsolete-tag', `Obsolete tag: ${tag.name}`, { tag: tag.name });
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
      reporter.report({ category: 'lint', path, ...tag.location, rule: 'homogeneous-tag', severity: level, message: `Tag ${name} appears on all siblings; consider moving it to their parent`, tag: name });
    }
  }
  for (const scope of scopes) {
    const inherited = new Set(scope.ancestors.flatMap(node => node.tags.map(tag => tag.name)));
    checkNodeTags(scope.node, inherited);
    if (scope.siblings) homogeneous(scope.siblings);
  }
  return new Set(scopes.flatMap(scope => scope.node.tags.map(tag => tag.location.line)));
}
