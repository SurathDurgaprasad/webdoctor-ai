import { mkdirSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { crawl } from './crawl.ts';
import { assertSafeTarget } from './safety.ts';
import { AuditContext, type StaticCheck } from './checks/context.ts';
import { linkCheck } from './checks/links.ts';
import { imageCheck } from './checks/images.ts';
import { mobileCheck } from './checks/mobile.ts';
import { performanceCheck } from './checks/performance.ts';
import { securityCheck } from './checks/security.ts';
import { seoCheck } from './checks/seo.ts';
import { contentCheck } from './checks/content.ts';
import { staticA11y } from './checks/a11y.ts';
import { scoreFindings, SEVERITY_ORDER } from './report/impact.ts';
import type { AuditOptions, AuditResult, Finding, PageResult } from './types.ts';

const STATIC_CHECKS: StaticCheck[] = [linkCheck, imageCheck, mobileCheck, performanceCheck, securityCheck, seoCheck];

export const DEFAULT_OPTIONS: Omit<AuditOptions, 'url'> = {
  maxPages: 10,
  engine: 'static',
  outDir: 'out',
  allowPrivate: false,
  userAgent: 'WebDoctorAI/0.1 (+website quality audit)',
  timeoutMs: 15000,
};

export async function runAudit(input: Partial<AuditOptions> & { url: string }): Promise<AuditResult> {
  const opts: AuditOptions = { ...DEFAULT_OPTIONS, ...input };
  const startedAt = new Date().toISOString();
  const start = await assertSafeTarget(opts.url, opts);
  mkdirSync(opts.outDir, { recursive: true });
  const fetchOpts = { allowPrivate: opts.allowPrivate, allowedHosts: opts.allowedHosts, userAgent: opts.userAgent, timeoutMs: opts.timeoutMs };
  const ctx = new AuditContext(start.origin, fetchOpts);
  const notes: string[] = [];

  const fetched = await crawl(start.toString(), opts.maxPages, fetchOpts);
  const findings: Finding[] = [];
  const parsed: { url: string; doc: Document }[] = [];
  const pages: PageResult[] = [];

  for (const page of fetched) {
    if (page.status !== 200) {
      findings.push({ rule: 'broken-internal-link', category: 'links', severity: 'critical', pageUrl: page.url, detail: `The audited page itself returns ${page.status || 'no response'}` });
      pages.push({ url: page.url, status: page.status, title: '', bytes: page.bytes, loadMs: page.loadMs, screenshots: [] });
      continue;
    }
    const doc = new JSDOM(page.html, { url: page.url, virtualConsole: new VirtualConsole() }).window.document;
    parsed.push({ url: page.url, doc });
    pages.push({ url: page.url, status: page.status, title: doc.title, bytes: page.bytes, loadMs: page.loadMs, screenshots: [] });
    for (const check of STATIC_CHECKS) findings.push(...(await check(page, doc, ctx)));
    if (opts.engine === 'static') findings.push(...(await staticA11y(page)));
  }
  findings.push(...contentCheck(parsed));

  if (opts.engine === 'browser') {
    // Imported lazily so the static engine works on hosts without Chromium.
    const { browserAudit } = await import('./browser/browserAudit.ts');
    const known = new Set(findings.filter((f) => f.target && /^https?:/.test(f.target)).map((f) => f.target!));
    const b = await browserAudit(pages, opts, known);
    findings.push(...b.findings);
    notes.push(...b.notes);
  } else {
    notes.push('Static engine: visual checks (overlapping elements, sideways scrolling, colour contrast, JavaScript console errors, screenshots and Lighthouse speed scores) run only with --engine browser.');
  }

  findings.sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity));
  return { target: start.toString(), startedAt, finishedAt: new Date().toISOString(), engine: opts.engine, pages, findings, score: scoreFindings(findings), notes };
}
