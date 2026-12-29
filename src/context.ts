import type { CrawledPage, CrawlResult, ResourceType } from './crawler.js';
import type { FetchResult } from './http.js';
import { RULES, type Rule } from './rules.js';
import type { Affected, Finding } from './types.js';

export interface ResourceInfo {
  url: string;
  type: ResourceType;
  foundOn: string[];
  result?: FetchResult;
}

export interface AuditContext {
  crawl: CrawlResult;
  pages: CrawledPage[];
  /** Unique sub-resources across all pages, keyed by URL. */
  resources: Map<string, ResourceInfo>;
  /** Link target URL -> pages it appears on. */
  linkRefs: Map<string, string[]>;
  /** Result of checking each link target (undefined if skipped). */
  linkResults: Map<string, FetchResult>;
  sitemap?: { url: string; result: FetchResult };
  findings: FindingCollector;
  checkExternal: boolean;
}

/** Collects findings and merges repeated occurrences of one rule. */
export class FindingCollector {
  private byRule = new Map<string, Finding>();
  private extraRules = new Map<string, Rule>();

  defineRule(rule: Rule): void {
    if (!RULES[rule.id] && !this.extraRules.has(rule.id)) this.extraRules.set(rule.id, rule);
  }

  add(ruleId: string, affected: Affected): void {
    const rule = RULES[ruleId] ?? this.extraRules.get(ruleId);
    if (!rule) throw new Error(`Unknown rule ${ruleId}`);
    let f = this.byRule.get(ruleId);
    if (!f) {
      f = {
        id: `F${String(this.byRule.size + 1).padStart(3, '0')}`,
        ruleId,
        category: rule.category,
        severity: rule.severity,
        title: rule.title,
        why: rule.why,
        fix: rule.fix,
        affected: [],
        ...(rule.learnMore ? { learnMore: rule.learnMore } : {}),
      };
      this.byRule.set(ruleId, f);
    }
    const existing = f.affected.find((a) => a.url === affected.url && a.detail === affected.detail);
    if (existing) {
      if (affected.foundOn) {
        existing.foundOn = [...new Set([...(existing.foundOn ?? []), ...affected.foundOn])];
      }
      return;
    }
    f.affected.push(affected);
  }

  list(): Finding[] {
    const order = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
    return [...this.byRule.values()].sort(
      (a, b) => order[a.severity] - order[b.severity] || b.affected.length - a.affected.length || a.ruleId.localeCompare(b.ruleId),
    );
  }
}

export function truncate(s: string, max = 160): string {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > max ? one.slice(0, max - 1) + '…' : one;
}
