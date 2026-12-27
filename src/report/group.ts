import { impactFor, SEVERITY_ORDER, SEVERITY_WEIGHT, type Impact } from './impact.ts';
import type { AuditResult, Category, Finding, Severity } from '../types.ts';

export interface Issue extends Impact {
  rule: string;
  category: Category;
  severity: Severity;
  findings: Finding[];
  pages: string[];
}

/** Merge findings of the same rule into one customer-facing issue that lists every page it appears on. */
export function groupIssues(result: AuditResult): Issue[] {
  const map = new Map<string, Issue>();
  for (const f of result.findings) {
    let i = map.get(f.rule);
    if (!i) {
      i = { rule: f.rule, category: f.category, severity: f.severity, findings: [], pages: [], ...impactFor(f) };
      map.set(f.rule, i);
    }
    i.findings.push(f);
    if (!i.pages.includes(f.pageUrl)) i.pages.push(f.pageUrl);
    if (SEVERITY_ORDER.indexOf(f.severity) < SEVERITY_ORDER.indexOf(i.severity)) i.severity = f.severity;
  }
  return [...map.values()].sort(
    (a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) || SEVERITY_WEIGHT[b.severity] * b.findings.length - SEVERITY_WEIGHT[a.severity] * a.findings.length,
  );
}

export function verdict(score: number): string {
  if (score >= 90) return 'Healthy';
  if (score >= 75) return 'Minor problems';
  if (score >= 50) return 'Needs attention';
  return 'Losing customers';
}

/** Deterministic plain-English diagnosis. An LLM can rewrite this (see README), but the facts always come from the checks. */
export function diagnosis(result: AuditResult, issues: Issue[]): string {
  if (result.aiSummary) return result.aiSummary;
  const urgent = issues.filter((i) => i.severity === 'critical' || i.severity === 'high');
  const pages = result.pages.length;
  if (!issues.length) return `We checked ${pages} page${pages === 1 ? '' : 's'} and found no problems.`;
  const top = urgent.slice(0, 3).map((i) => i.title.toLowerCase());
  const lead = urgent.length
    ? `${urgent.length} problem${urgent.length === 1 ? '' : 's'} can stop customers from finding, reading or contacting you. The most serious: ${top.join('; ')}.`
    : 'Nothing is stopping customers outright, but several smaller problems make the site feel slower and less trustworthy.';
  return `We checked ${pages} page${pages === 1 ? '' : 's'} and found ${issues.length} kinds of problem. ${lead}`;
}
