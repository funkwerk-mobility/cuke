# Cuke reference

Gherkin Toolkit is an early-stage command-line tool for checking Gherkin feature files. It requires Node.js 22.18 or newer.

```sh
npm install
npm run build
node dist/cli.js check features/ path/to/example.feature
```

Directories are searched recursively for `.feature` files. Pass individual paths to check a selection; shell glob expansion is supported. Valid files produce no output. Syntax errors are printed with file, line and column and cause a nonzero exit status. Running `check` without paths succeeds silently. Add `--verbose` to show each check as it starts for each file, including parsing before the selected checks.

For development, run `npm run lint`, `npm run typecheck` and `npm test` (Vitest).

## Diagnostics

Human-readable diagnostics go to standard error as `path:line:column: message [severity, rule]`. Errors make the command fail; warnings do not. Parsing errors do not prevent checking other files. By default at most 100 diagnostics are displayed, followed by a count of hidden diagnostics; every finding affects the exit status, including hidden ones. Set the limit in YAML or override it for one invocation:

```yaml
diagnostics:
  limit: 50
```

```sh
cuke check --limit 25 features/
cuke check --json features/
cuke check --html report.html features/
```

The limit is a nonnegative integer; zero hides all terminal diagnostic details. `--json` writes one JSON object to standard output with `diagnostics`, `total`, and `fixes`. JSON output includes all diagnostics regardless of the display limit. Each diagnostic contains `rule` and `severity`, a `category` (`format`, `lint`, or `spell`) for check-specific findings, plus `word` for spelling findings; file-specific findings also include `path` and, where available, `line` and `column`. JSON diagnostics do not contain messages. Some errors include a stable `reason` and structured details: command errors can include `option` and `value`; configuration errors can include `configFile`, `setting`, `constraint` and `value`; filesystem errors can include `systemCode`. `invalid-configuration` identifies a validation failure but does not yet identify the individual setting. `fixes` contains human-readable descriptions of applied changes. In JSON mode verbose progress goes to standard error, keeping standard output machine-readable. JSON output is emitted even when there are no findings.

## Configuration

Cuke loads `.cuke.yml` from the current working directory when present. An explicit `--config` takes precedence; otherwise, the wizard’s remembered selection is used if no local file exists. Cuke does not search parent directories. Pass any YAML file explicitly with `--config`:

```yaml
extends: ../shared/cuke.yml
checks:
  - spell
```

`extends` is optional and resolved relative to the file that declares it. A `checks` list replaces the inherited list; an empty list disables all optional checks. Parsing still runs for every selected file. Without a configuration, spelling is enabled. The available checks are `format`, `lint`, and `spell`.

Use `cuke check spell lint --config project/.cuke.yml features/` to select checks for one run. Check names must precede the first path; options may appear before or after them. Use `--` before paths to disambiguate a file or directory named `format`, `lint`, or `spell`, for example `cuke check lint -- spell`. Command-line paths are relative to the working directory. Invalid configurations and missing option values cause an error. `cuke format` formats in place; `cuke lint` and `cuke spell` run their respective checks.

With `cuke check --fix`, selected formatting fixes are applied first; lint and spelling then check the formatted feature. Spelling fixes add unknown words to custom dictionaries, rather than editing the feature text. Cuke reports changes and any findings that remain after those additions; errors still produce a nonzero exit status. An error in one check does not prevent the other selected checks from running on a parsed feature. Parsing is shared, and spelling dictionaries are loaded only when spelling is selected. Installed checks and dictionaries work offline. An inaccessible dictionary path is reported once per invocation; other selected checks continue.

Run `cuke configure` in a terminal to create or edit a YAML configuration interactively. The default path is a local `.cuke.yml`, then the remembered selection, then a new `.cuke.yml`. Select one or more sections with Space: default checks, table headers, formatting, text, structure, tag or name rules, or spelling. Unselected sections remain unchanged. The spelling section includes its dictionary path, English specification language and optional language overrides. Use the arrow keys and space bar to choose options. The dictionary path is relative to the working directory and defaults to `spellchecker`; the wizard stores the path as entered. Existing settings and YAML comments are preserved. When lint is enabled, the wizard groups rules by text, structure, tags and names. For each group, select enabled rules and then select which ones are warnings; the others are errors. Comment exceptions, restricted patterns, quotation pairs, tag conventions, restricted or obsolete tag lists, and some spelling settings can be edited in YAML. The corresponding rules that require these lists are not offered in the wizard.

The wizard shows the relationship between content, the shared table setting, and the separate step-table and Examples-table overrides. The selections are independent: a broader setting supplies a default, and a more specific selection overrides it. Table headers use the specification language unless a table-header language override is configured.

Step tables are checked in the step-table language by default, including the first row. To treat the first row as a header and check it in the specification language instead, enable the wizard's table-header switch or set this top-level convention:

```yaml
tables:
  stepHeader: true
```

The setting is inherited by extended configurations and can be overridden with `false`. It records a table convention independently of spelling, so future rendering can use it too; rendering is not yet implemented.

The wizard remembers the chosen configuration for subsequent checks when completed. Escape cancels without saving. `cuke configure --config project/.cuke.yml` opens a specific configuration, `cuke configure --show` displays the remembered path, and `cuke configure --clear` forgets it. The selection is stored in `$XDG_CONFIG_HOME/cuke/selection.json`, or `~/.config/cuke/selection.json` when `XDG_CONFIG_HOME` is unset. Explicit `--config` overrides it. A home configuration such as `~/.cuke.yml` is selected automatically only when the current directory is the home directory, or when it was previously selected in the wizard. The configuration path prompt expands a leading `~` or `$HOME`.

## Formatting

Run `cuke format features/` to format feature files in place. To check formatting without changing files, use `cuke check features/` (with formatting enabled in the configuration) or `cuke check format features/`. The format command is equivalent to `cuke check format --fix features/`.

Select formatting alongside other checks with `checks: [format, spell]`. Tag lines are preserved by default; set `format.tags` to `one-per-line` or `single-line` to choose another layout. Inline explanations stay attached to their tags.

```yaml
checks: [format, spell]
format:
  tags: preserve
  printWidth: 120
  tabWidth: 2
  useTabs: false
```

When no Cuke configuration is selected, formatting reads `.prettierrc.yml` in the current working directory if present: `printWidth`, `tabWidth`, and `useTabs` set the corresponding formatting options. Other Prettier settings are ignored, and tag line breaks are kept. A selected Cuke configuration takes precedence; Cuke does not load the Prettier file in that case.

Prose is wrapped to `printWidth`, and tags wrap at that width when kept together. `tabWidth` controls spaces per level, or the display width of a tab when `useTabs` is true. Whitespace in docstrings, quoted text, and table padding is preserved. Fixing repeated spaces in step text can change which step definition matches.

## Lint

Enable lint with `checks: [lint]` or run `cuke lint features/`. Lint reuses the parsed feature and checks scenarios inside Rules as well as those directly under a Feature. These are the default rules:

| Rule | Default | Behavior |
| --- | --- | --- |
| `comment` | warning | Warn about comments, except Gherkin language directives and `# style: column-header`. |
| `unterminated-quote` | error | Report unclosed double quotes in steps and descriptions; a description can span lines. Backslash-escaped quotes and apostrophes are not delimiters. |
| `empty-feature` | off | Report feature files without scenarios, including scenarios nested in Rules. |
| `empty-background` | off | Report Backgrounds without steps. |
| `background-only-scenario` | off | Report a Background that applies to exactly one scenario, counting scenarios in Rules for a Feature Background. |
| `scenario-size` | off | Report scenarios or Backgrounds exceeding their configured step limits. |
| `empty-scenario` | error | Report a scenario or outline without steps. An unusually indented next scenario may be identified as possible prose. |
| `restricted-pattern` | warning | Check configured regular expressions in selected text regions. |
| `quotation-style` | off | Flag configured disallowed quotation pairs and suggest the expected pair. |
| `step-period` | off | Flag a trailing period in step text. |
| `spelling-option` | warning | Check Cuke spelling tags and their values. When spelling also runs, its error is reported instead. |
| `tag-form` | off | Check configured tag forms and values. |
| `tag-dependency` | off | Require a matching companion tag. |
| `duplicate-tag` | off | Flag repeated identical tags on the same element. |
| `superfluous-tag` | off | Flag a tag already inherited from a Feature, Rule or Scenario. |
| `homogeneous-tag` | off | Flag tags shared by every sibling when there are at least two; consider moving them to their parent. |
| `restricted-tag` | off | Flag exact tags listed in `lint.restrictedTags`. |
| `obsolete-tag` | off | Flag exact tags listed in `lint.obsoleteTags`. |
| `keyword-in-prose` | warning | Flag active-language Gherkin keywords at the start of parsed description lines. |
| `step-flow` | off | Require Given, When and Then phases to appear in order. |
| `initial-conjunction` | off | Require a step sequence to begin with an explicit Given, When or Then. |
| `missing-when` | off | Require an explicit When in each nonempty scenario. |
| `missing-then` | off | Require an explicit Then in each nonempty scenario. |
| `single-when` | off | Flag consecutive When steps, including conjunctions following When. |
| `use-conjunction` | off | Require a conjunction between consecutive steps of the same kind. |
| `background-given` | off | Require Background steps to be Given steps or their conjunctions. |
| `use-background` | off | Flag Given prefixes shared by all sibling scenarios or repeated from an applicable Background. |
| `feature-name` | off | Require a Feature name. |
| `scenario-name` | off | Require Scenario and Scenario Outline names. |
| `feature-description` | off | Require a Feature description. |
| `duplicate-scenario-name` | off | Flag repeated nonempty Scenario and Outline names within a feature, including Rules. Comparison is case-sensitive. |
| `name-capitalization` | off | Check the first letter of Feature and Scenario names. |
| `feature-filename` | off | Compare the Feature name with the feature filename. |
| `examples-name` | off | Require a name for each Examples block. |
| `examples-table` | off | Require a header and at least one body row in each Examples block. |
| `outline-examples` | off | Require Examples blocks in Scenario Outlines. |
| `minimum-examples` | off | Require a minimum number of body rows across an outline's Examples blocks. |
| `unused-example-variable` | off | Flag Examples header columns unused by the outline name, steps, step tables and docstrings. |

Configure individual severities as `off`, `warning`, or `error`. Additional comment exceptions are regular expressions matched against the comment, including its `#` and excluding leading whitespace:

```yaml
checks: [format, lint, spell]
lint:
  rules:
    comment: warning
    unterminated-quote: error
    empty-scenario: error
    keyword-in-prose: warning
  minimumExampleRows: 2
  commentExceptions:
    - '^# TODO:'
```

The step rules recognize the feature language, including conjunctions; `*` is a conjunction. Shared Given comparisons include step text and table or docstring contents; steps containing outline placeholders are excluded. Rule scenarios are compared within their own Rule, and inherit Feature and Rule Backgrounds. The new step rules are off by default and can be enabled individually in YAML or the wizard.

The `scenario-size` rule counts a Scenario or Background’s own steps; it does not add inherited Background steps or count table rows. Set `lint.maxScenarioSteps` and `lint.maxBackgroundSteps` to positive integers (both default to 15); the wizard asks for both when the rule is enabled. JSON size diagnostics include `subject` (`scenario` or `background`), `count`, and `limit`.

Configure restricted patterns in YAML. Each entry has a JavaScript Unicode regular expression in `pattern`, a nonempty `regions` list (`title`, `prose`, `step`, `table`, or `docstring`), and optional `severity` (`off`, `warning`, or `error`). The rule severity is the default for entries without their own severity; setting the rule to `off` disables all patterns. With no configured patterns nothing is reported. `stepKinds` optionally restricts matches in steps and their tables and docstrings to `given`, `when`, or `then`; And, But and `*` inherit the preceding step's kind, and an initial conjunction has no kind. Kinds are recognized in the feature language. If a pattern also targets titles or prose, `stepKinds` does not restrict those regions. Examples tables have no step kind.

By default, matching excludes double-quoted text, including spans across lines of prose or a docstring; `includeQuoted: true` includes it. Backslash-escaped double quotes do not change the quoted span. `ignoreCase: true` enables case-insensitive matching. Patterns operate on individual source lines and table cells. Tags and comments are excluded. Zero-width matches are reported at their position; quote exclusion uses the character at that position, or the preceding character at the end of a line. Each match reports its location and pattern; JSON also includes `pattern` and `match`. Matches indicate a configured convention, not whether a sentence is semantically correct. A child configuration replaces the inherited `patterns` list.

```yaml
lint:
  rules:
    restricted-pattern: warning
  patterns:
    - pattern: '\bshould\b'
      regions: [step]
      stepKinds: [then]
      severity: error
      includeQuoted: false
      ignoreCase: true
    - pattern: '`'
      regions: [prose]
      severity: warning
```

Configure quotation pairs in YAML; they are literal, nonempty strings. Matched pairs are checked in titles, descriptions, steps, table cells and docstrings; tags and comments are excluded. Each pair must occur within a single line. Escaped marks are ignored. The expected pair is used in the diagnostic and defaults to straight double quotes. An empty disallowed list (the default) reports nothing. In inherited configurations, `disallowed` replaces the previous list, while `expected` can be overridden independently.

```yaml
lint:
  rules:
    quotation-style: warning
    step-period: error
  quotation:
    disallowed:
      - { start: '“', end: '”' }
      - { start: '„', end: '“' }
    expected: { start: '"', end: '"' }
```

Tag checks apply to Feature, Rule, Scenario and Examples tags. `restrictedTags` and `obsoleteTags` are lists of exact tag names including `@`; inherited configuration lists are replaced when overridden. Enable the corresponding rule separately, for example:

```yaml
lint:
  rules:
    restricted-tag: error
    obsolete-tag: warning
  restrictedTags: ['@blocked']
  obsoleteTags: ['@old']
```

When `minimum-examples` is enabled, `lint.minimumExampleRows` sets the minimum total number of body rows per outline (default 2). It must be a positive integer and can be set in YAML or in the wizard when the rule is enabled. Each Examples block is checked separately for unused columns.

Set `lint.nameCapitalization` to `upper` (default) or `lower`; it checks the first Unicode letter in each name. The wizard offers this setting when the rule is enabled.

`lint.filenameNormalization` controls `feature-filename`: `kebab-case` (default) and `snake_case` lowercase both the title and filename, normalize Unicode to NFC, and replace runs of non-alphanumeric characters with the respective separator; `exact` compares the title and filename literally. The `.feature` extension and directory are excluded. The wizard offers the same choices.

Extended configurations merge rules by name; a `commentExceptions` list replaces the inherited list. Invalid rule names, severities and regular expressions are configuration errors. Lint does not fix findings.

Configure conventions for a tag's exact base name independently of other tag checks:

```yaml
lint:
  rules:
    tag-form: error
    tag-dependency: warning
  tagConventions:
    - tag: '@skip'
      equals: prohibited
      parentheses: required
      value: '^BUG-[0-9]+$'
      requires: '^@tracked(=|$)'
```

Each form can be `required` or `prohibited`; omit it to allow either. A bare tag is allowed unless a form or value is required. A required form must have a nonempty value. `value` is a JavaScript regular expression in Unicode mode applied to the value inside either form; anchor it to match the whole value. `requires` is a regular expression applied to complete tags, including `@`, on the same element or inherited from its ancestors; the triggering tag cannot satisfy its own dependency. These checks apply to Feature, Rule, Scenario and Examples tags and do not infer runner behavior. A child configuration replaces the whole `tagConventions` list. JSON diagnostics include `tag` and `expected`.

## Spelling

Feature, rule, scenario and Examples tags support `@spellchecker-ignore=tables,examples,docStrings`. Exclusions accumulate in nested scopes: `tables` skips step data tables, `examples` skips Examples values (not headers), and `docStrings` skips docstring contents. Prose and steps continue to be checked. An Examples tag applies only to that Examples block. Invalid options produce an error.

The tag `@spellchecker-language=de` changes the language for Examples values and docstrings in its scope; it does not change steps, step tables or Examples headers. An Examples tag affects that block only. A docstring can set its own language with an opening delimiter such as `"""language=de`. See [locale definitions](../src/policies.ts) for supported values. Other typed docstrings are handled separately.

Enable spelling with `checks: [spell]` in YAML, or run it on its own:

```sh
cuke spell --dictionary spellchecker/ features/
```

See [locale definitions](../src/policies.ts) for the supported languages. By default the Gherkin dialects `en` and `de` map to `en-US` and `de-DE`. Prose, steps, data tables, Examples headers and values, and docstrings are checked. Syntax is checked before spelling even when only spelling is selected.

Docstrings tagged `json` or `application/json` are checked as JSON: property names and string values are checked, including words in identifiers and JSON escapes. Other content types and untyped docstrings are checked as plain text by default. Configure exceptions per content type:

```yaml
spell:
  docStringTypes:
    application/problem+json: json
    xml: text
    binary: ignore
```

Content-type names are matched case-insensitively against lowercase configuration keys. The modes are `json`, `text` and `ignore`; child configurations override individual keys. The normal docstring language policy applies to checked content. JSON mode scans string tokens and does not validate JSON syntax.

A custom dictionary directory contains UTF-8 word lists with one word per line; blank lines and lines starting with `#` are ignored. Prefix a word with `!` to forbid it, even if an ordinary dictionary accepts it. Locale-specific forbidden entries apply only to their locale. In a region with multiple locales, a word is accepted if any selected locale accepts it; forbidden entries in shared dictionaries apply everywhere. Locale-specific files are selected only for their locale: `en-US.dic` or `en.dic` for US English, `en-GB.dic` for British English, and `de-DE.dic` or `de.dic` for German. French uses `fr-FR.dic` and `fr.dic`; Bokmål uses `nb-NO.dic`, `nb.dic` and `no.dic`; Luxembourgish uses `lb-LU.dic` and `lb.dic`. All matching filenames are loaded if present. These files are optional. A directly configured dictionary file follows the same naming rules: language-code names apply only to their corresponding locale, and non-language names are shared. Use language-code names for directly configured language dictionaries.

All non-language `.dic` files in the directory, such as `places.dic` and `terms.dic`, are used in every spelling region. Filenames matching Gherkin keyword languages, locale codes such as `en-GB`, and common language names such as `english` and `german` are treated as language dictionaries and are not shared. Use language-code names for locale dictionaries.

```yaml
checks: [spell]
dictionary: ./spellchecker
spell:
  specification:
    en: en-US
    de: de-DE
  content:
    locales: [en-US, de-DE]
  prose:
    locales: [en-US, en-GB]
  tables:
    locales: [en-US, de-DE]
  quotes:
    locales: [en-US, de-DE]
```

`specification` maps each feature's Gherkin keyword language to one spelling locale for titles and unquoted step text. Defaults are `en: en-US`, `de: de-DE`, `fr: fr-FR` and `no: nb-NO`; an unmapped, unsupported keyword language is an error. The previously supported `dialects` map remains available; `specification` takes precedence when both specify a language.

`prose` covers descriptive paragraphs and defaults to the specification locale independently of `content`. The `content` policy is the default for `quotes` in titles, prose and steps, `docStrings`, step `dataTables`, and `examples` values. Without an override, content also defaults to the specification locale. `tables` overrides `content` for both data tables and Examples values; `dataTables` and `examples` override `tables`. Table headers use the specification locale unless `tableHeaders` is configured. A region accepts a word if any of its selected locales or a shared dictionary accepts it. A region can use `locale` for one language or `locales` for a nonempty list; a list replaces an inherited list.

Double-quoted spans in titles, steps and descriptive prose use the `quotes` policy; escaped quotation marks are kept within the span. A quote inside a table or docstring uses the table or docstring policy instead. Unmatched quotes remain part of the surrounding text. Unquoted title text uses the specification policy.

Tags override spelling settings for a Feature, Rule, Scenario or Examples block:

| Tag | Effect |
| --- | --- |
| `@spell=off` | Disable spelling in the scope. |
| `@spell.specification=en-GB` | Set the single language for titles, steps, and headers. |
| `@spell.prose=en-GB,de-DE` | Set languages for prose. |
| `@spell.content=en-US,de-DE` | Set default languages for content regions. |
| `@spell.quotes=de-DE` | Set languages for quoted content. |
| `@spell.tables=de-DE` | Set languages for step data tables and Examples values. |
| `@spell.data-tables=de-DE` | Set languages for step data tables. |
| `@spell.tables.headers=en,de` | Set languages for table headers. |
| `@spell.examples=de-DE` | Set languages for Examples values. |
| `@spell.docstrings=de-DE` | Set languages for docstrings. |

`en` and `de` follow the configured `spell.specification` mapping for those Gherkin keyword languages; without a mapping they mean `en-US` and `de-DE`. Explicit locales such as `en-GB` always retain their meaning. The wizard’s English specification language selection therefore also sets the meaning of `en`.

The `tableHeaders` YAML region and `@spell.tables.headers` tag apply to Examples headers and, when `tables.stepHeader` is enabled, the first row of step data tables. They do not change whether a row is a header.

Use `off` in place of a locale list to disable a region, for example `@spell.tables=off`. A narrower region can re-enable checking with a locale list. The specification language must be one locale and cannot be `off`; use `@spell=off` to disable spelling across the scope. A Feature-only tag `@step-data-table-header=true` or `@step-data-table-header=false` overrides the configured convention for the entire Feature.

Within each scope a more specific region overrides a broader one; a child scope overrides its parent, even when the parent is more specific. Policies apply in configuration, Feature, Rule, Scenario, then Examples scope order. Locale lists replace earlier selections, not append to them. A docstring's `language=...` overrides its language when it is checked. The earlier tags such as `@spell-content=en-US,de-DE`, `@spell-dataTables=de-DE`, and `@spell-docStrings=de-DE` remain supported. Legacy `@spellchecker-ignore` exclusions continue to accumulate and cannot be overridden by language tags.

Shared configuration inheritance merges spelling settings by region and property. A YAML `dictionary` path is relative to the working directory, including when inherited; `--dictionary` overrides it using the same base. Spelling is enabled without a configuration; parsing always runs before selected checks.

Spelling fixes do not correct words in feature files. After reviewing the unknown words and correcting any mistakes, run `cuke spell --fix --dictionary spellchecker/ features/` to add the remaining unknown words to custom dictionaries. The command reports each addition, so you can review the dictionary changes. A forbidden word remains an error and is never added. The command rechecks after additions and reports any remaining findings. It requires an existing dictionary directory (or an existing direct dictionary file) to fix unknown words. New entries are inserted near alphabetical position without reordering existing entries or comments.

Additions go to the applicable specification-language dictionary: `en.dic` for US English, `en-GB.dic` for British English, `de.dic` for German, `fr.dic` for French, `nb.dic` for Bokmål, or `lb.dic` for Luxembourgish, even for a region with a different or multiple locales. A direct dictionary file is always its own destination. The specification language may differ from a region's selected locales, leaving a word unresolved; the recheck reports it.

Compatible `dictionary-*` Hunspell packages declared as runtime dependencies are discovered from their package name and loaded on demand. Use a package named `dictionary-<language>` or `dictionary-<language>-<region>` exporting a default object with `aff` and `dic` byte arrays. CSpell dictionaries are preferred; the Hunspell adapter supports dictionaries when a CSpell dictionary is unavailable. Luxembourgish (`lb` or `lb-LU`) uses the adapter. The Gherkin parser has no Luxembourgish keyword dialect, but Luxembourgish can be selected for a region or as the specification language using a tag or configuration. The adapter does not implement every Hunspell affix option, so some valid words may need custom dictionary entries.

The dictionaries have separate licenses; see [third-party dictionary notices](../THIRD_PARTY_NOTICES.md) for licenses, source locations and distribution notes.

*This project was developed by humans with the assistance of AI tools, including OpenAI Codex.*

### HTML report

Run `cuke check --html report.html features/` to write a self-contained HTML report that opens directly in a browser, including from a `file:` URL. The report groups findings by directory and feature file and offers severity and category filters. It contains all diagnostics regardless of `--limit`, and retains fixes. The command writes no report data to standard output; verbose progress goes to standard error. Errors still produce a nonzero exit status, so CI must publish the report even on failure. `--html` requires a filename and cannot be combined with `--json`. A pre-existing output file is overwritten.

The report viewer template is part of the application in `src/report-template.html`.

