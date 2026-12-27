import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { chromium, devices, type Browser, type BrowserContext, type Page } from 'playwright';
import { axeToFindings } from '../checks/a11y.ts';
import { assertSafeTarget } from '../safety.ts';
import type { AuditOptions, Finding, PageResult } from '../types.ts';
import { findOverlaps, findOverflow, findSmallTargets, type Box } from './inPage.ts';

const require = createRequire(import.meta.url);
const AXE_SOURCE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

const DESKTOP = { viewport: { width: 1366, height: 900 } };
const MOBILE = devices['Pixel 7'];

function slug(url: string): string {
  const u = new URL(url);
  return (u.pathname.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home').slice(0, 40);
}

/**
 * Blocks every request whose host fails the SSRF guard, so a page cannot make
 * our browser reach internal addresses on the auditing server.
 */
async function guardContext(ctx: BrowserContext, opts: AuditOptions) {
  await ctx.route('**/*', async (route) => {
    const u = route.request().url();
    if (u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
    try {
      await assertSafeTarget(u, { allowPrivate: opts.allowPrivate });
      return route.continue();
    } catch {
      return route.abort('blockedbyclient');
    }
  });
}

/**
 * Screenshot of the area around a defect, with a red box drawn round it.
 * Boxes are in document coordinates, so the capture uses fullPage with a clip
 * clamped to the document. Returns undefined if the capture fails, so a
 * screenshot problem never aborts the audit.
 */
async function shotAround(page: Page, box: Box, path: string): Promise<boolean> {
  const pad = 60;
  try {
    const doc = await page.evaluate(() => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight }));
    const x = Math.max(0, Math.min(box.x - pad, doc.w - 1));
    const y = Math.max(0, Math.min(box.y - pad, doc.h - 1));
    const clip = { x, y, width: Math.max(1, Math.min(box.width + pad * 2, doc.w - x)), height: Math.max(1, Math.min(box.height + pad * 2, 700, doc.h - y)) };
    await page.evaluate((b) => {
      const d = document.createElement('div');
      d.setAttribute('data-webdoctor-mark', '');
      Object.assign(d.style, { position: 'absolute', left: `${b.x - 4}px`, top: `${b.y - 4}px`, width: `${b.width + 8}px`, height: `${b.height + 8}px`, border: '3px solid #e5484d', borderRadius: '6px', zIndex: '2147483647', pointerEvents: 'none' });
      document.body.appendChild(d);
    }, box);
    await page.screenshot({ path, clip, fullPage: true, type: 'jpeg', quality: 75 });
    return true;
  } catch {
    return false;
  } finally {
    await page.evaluate(() => document.querySelectorAll('[data-webdoctor-mark]').forEach((e) => e.remove())).catch(() => {});
  }
}

async function visit(ctx: BrowserContext, url: string, timeoutMs: number) {
  const page = await ctx.newPage();
  const consoleErrors: string[] = [];
  const failed: string[] = [];
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
  page.on('pageerror', (e) => consoleErrors.push(`${e.name}: ${e.message}`));
  // ERR_ABORTED follows an HTTP error or a navigation and only repeats it.
  page.on('requestfailed', (r) => !/ERR_BLOCKED_BY_CLIENT|ERR_ABORTED/.test(r.failure()?.errorText ?? '') && failed.push(`${r.url()} (${r.failure()?.errorText})`));
  page.on('response', (r) => r.status() >= 400 && failed.push(`${r.url()} (HTTP ${r.status()})`));
  await page.goto(url, { waitUntil: 'load', timeout: timeoutMs });
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  return { page, consoleErrors, failed };
}

export async function browserAudit(pages: PageResult[], opts: AuditOptions, known: Set<string> = new Set()): Promise<{ findings: Finding[]; notes: string[] }> {
  const findings: Finding[] = [];
  const notes: string[] = [];
  const shotsDir = join(opts.outDir, 'screenshots');
  const { mkdirSync } = await import('node:fs');
  mkdirSync(shotsDir, { recursive: true });

  let browser: Browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--disable-dev-shm-usage'] });
  } catch (err) {
    notes.push(`Browser engine unavailable (${(err as Error).message.split('\n')[0]}); visual checks skipped.`);
    return { findings, notes };
  }
  try {
    const desktop = await browser.newContext({ ...DESKTOP, userAgent: opts.userAgent });
    const mobile = await browser.newContext({ ...MOBILE });
    await guardContext(desktop, opts);
    await guardContext(mobile, opts);
    let n = 0;
    for (const p of pages.filter((x) => x.status === 200)) {
      const s = slug(p.url);
      // Desktop pass: screenshot, console, failed requests, overlap, full axe (including contrast).
      const d = await visit(desktop, p.url, opts.timeoutMs);
      const dPath = join(shotsDir, `${s}-desktop.jpg`);
      await d.page.screenshot({ path: dPath, type: 'jpeg', quality: 70, fullPage: true, clip: undefined }).catch(() => {});
      p.screenshots.push({ label: 'Desktop 1366px', path: `screenshots/${s}-desktop.jpg` });
      // "Failed to load resource" console lines repeat failed requests, reported separately.
      for (const e of [...new Set(d.consoleErrors)].filter((x) => !/^Failed to load resource/.test(x)).slice(0, 5)) {
        findings.push({ rule: 'console-error', category: 'stability', severity: 'high', pageUrl: p.url, detail: 'JavaScript error in the browser console', evidence: e.slice(0, 300) });
      }
      // Skip files the static checks already reported as broken links, images, scripts or stylesheets.
      for (const f of [...new Set(d.failed)].filter((x) => !known.has(x.replace(/ \(.*\)$/, ''))).slice(0, 5)) {
        findings.push({ rule: 'failed-request', category: 'stability', severity: 'medium', pageUrl: p.url, detail: `Request failed: ${f}`, evidence: f });
      }
      await d.page.addScriptTag({ content: AXE_SOURCE });
      const axe = await d.page.evaluate(async () => (window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: unknown[] }> } }).axe.run(document, { resultTypes: ['violations'] }));
      findings.push(...axeToFindings(p.url, axe.violations as Parameters<typeof axeToFindings>[1]));
      for (const o of (await d.page.evaluate(findOverlaps)).slice(0, 5)) {
        const path = `screenshots/${s}-overlap-${++n}.jpg`;
        const shot = await shotAround(d.page, o.box, join(opts.outDir, path));
        findings.push({ rule: 'overlapping-elements', category: 'layout', severity: 'high', pageUrl: p.url, detail: `"${o.label}" is covered by ${o.coveredBy} on desktop`, target: o.selector, screenshot: shot ? path : undefined, reproduce: [`Open ${p.url} at 1366px wide`, `Look at ${o.selector}`, `It sits underneath ${o.coveredBy}; clicks go to the covering element`] });
      }
      await d.page.close();

      // Mobile pass: screenshot, sideways overflow, overlap, tap targets.
      const m = await visit(mobile, p.url, opts.timeoutMs);
      const mPath = `screenshots/${s}-mobile.jpg`;
      await m.page.screenshot({ path: join(opts.outDir, mPath), type: 'jpeg', quality: 70, fullPage: true }).catch(() => {});
      p.screenshots.push({ label: 'Mobile (Pixel 7)', path: mPath });
      const ov = await m.page.evaluate(findOverflow);
      if (ov) {
        const path = `screenshots/${s}-overflow-${++n}.jpg`;
        const shot = await shotAround(m.page, ov.box, join(opts.outDir, path));
        findings.push({ rule: 'horizontal-overflow', category: 'mobile', severity: 'high', pageUrl: p.url, detail: `Page is ${ov.scrollWidth}px wide on a ${ov.viewport}px phone screen; widest element: ${ov.selector}`, target: ov.selector, screenshot: shot ? path : undefined, reproduce: [`Open ${p.url} on a phone (or DevTools, Pixel 7)`, 'Swipe left: the page scrolls sideways'] });
      }
      for (const o of (await m.page.evaluate(findOverlaps)).slice(0, 5)) {
        const path = `screenshots/${s}-m-overlap-${++n}.jpg`;
        const shot = await shotAround(m.page, o.box, join(opts.outDir, path));
        findings.push({ rule: 'overlapping-elements', category: 'layout', severity: 'high', pageUrl: p.url, detail: `"${o.label}" is covered by ${o.coveredBy} on mobile`, target: o.selector, screenshot: shot ? path : undefined, reproduce: [`Open ${p.url} on a phone`, `Try to tap "${o.label}"`, `The tap lands on ${o.coveredBy}`] });
      }
      const small = await m.page.evaluate(findSmallTargets);
      if (small.length) {
        findings.push({ rule: 'small-tap-target', category: 'mobile', severity: 'low', pageUrl: p.url, detail: `${small.length} tap target(s) smaller than 24×24 px on mobile`, evidence: small.slice(0, 5).join('\n') });
      }
      await m.page.close();
    }
  } finally {
    await browser.close();
  }

  if (process.env.WEBDOCTOR_LIGHTHOUSE !== '0') {
    try {
      const { lighthouseFindings } = await import('./lighthouse.ts');
      findings.push(...(await lighthouseFindings(pages[0].url, chromium.executablePath())));
    } catch (err) {
      notes.push(`Lighthouse skipped: ${(err as Error).message.split('\n')[0]}`);
    }
  }
  return { findings, notes };
}
