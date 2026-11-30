import { readFileSync, writeFileSync } from 'node:fs';

export type ErrorDetails = { reason: string; configFile?: string; option?: string; value?: unknown; setting?: string; constraint?: string; systemCode?: string };

export class DetailedError extends Error {
  constructor(message: string, readonly details: ErrorDetails) { super(message); }
}

export type Diagnostic = { category?: 'format' | 'lint' | 'spell'; path?: string; line?: number; column?: number; rule: string; severity: 'error' | 'warning'; message?: string; reason?: string; configFile?: string; option?: string; value?: unknown; setting?: string; constraint?: string; systemCode?: string; word?: string; tag?: string; expected?: string; pattern?: string; match?: string; subject?: 'scenario' | 'background'; count?: number; limit?: number; difference?: string; keyword?: string; suspiciousLine?: number; suspiciousKeyword?: string; equals?: string; parentheses?: string; valuePattern?: string };
export type OutputFormat = 'human' | 'json' | 'html';

function renderMessage(finding: Diagnostic): string {
  switch (finding.rule) {
    case 'format':
      if (finding.reason === 'missing-blank-line') return 'Expected a blank line before this line';
      if (finding.reason === 'unexpected-blank-line') return 'Unexpected blank line';
      return 'Formatting differs here';
    case 'unknown-word': return `unknown word: ${finding.word}`;
    case 'forbidden-word': return `forbidden word: ${finding.word}`;
    case 'keyword-in-prose': return `Gherkin keyword ${finding.keyword} at the start of prose`;
    case 'empty-scenario': return `Scenario has no steps${finding.suspiciousLine === undefined ? '' : `; line ${finding.suspiciousLine}: ${finding.suspiciousKeyword} may be prose`}`;
    default: return finding.message ?? finding.rule;
  }
}

export class Reporter {
  private findings: Diagnostic[] = [];
  private spellingOptions = new Set<string>();
  private total = 0;
  private errors = 0;
  private fixes: string[] = [];
  constructor(private format: OutputFormat, private limit: number, private htmlFile?: string) {}
  report(finding: Diagnostic): void {
    if (finding.rule === 'spelling-option') {
      const key = JSON.stringify([finding.path, finding.line, finding.column]);
      if (this.spellingOptions.has(key)) return;
      this.spellingOptions.add(key);
    }
    this.total++;
    if (finding.severity === 'error') this.errors++;
    if (this.format !== 'human' || this.findings.length < this.limit) this.findings.push(finding);
  }
  fixed(message: string): void { this.fixes.push(message); }
  progress(message: string): void {
    if (this.format !== 'human') console.error(message); else console.log(message);
  }
  finish(): void {
    const hidden = this.total - this.findings.length;
    if (this.format !== 'human') {
      const diagnostics = this.findings.map(finding => {
        const { message: _message, ...structured } = finding;
        return structured;
      });
      const data = JSON.stringify({ diagnostics, total: this.total, fixes: this.fixes });
      if (this.format === 'json') console.log(data);
      else {
        const template = readFileSync(new URL('../src/report-template.html', import.meta.url), 'utf8');
        const embedded = data.replaceAll('<', '\\u003c');
        writeFileSync(this.htmlFile!, template.replace('<!-- embedded-report -->', () => `<script id="report-data" type="application/json">${embedded}</script>`));
      }
    } else {
      for (const message of this.fixes) console.log(message);
      for (const finding of this.findings) {
        const location = finding.path ? `${finding.path}${finding.line === undefined ? '' : `:${finding.line}:${finding.column ?? 1}`}: ` : '';
        console.error(`${location}${renderMessage(finding)} [${finding.severity}, ${finding.rule}]`);
      }
      if (hidden) console.error(`${hidden} additional diagnostic${hidden === 1 ? '' : 's'} not shown.`);
    }
    if (this.errors) process.exitCode = 1;
  }
}
