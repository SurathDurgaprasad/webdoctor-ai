import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'node:http';
import { startFixture } from './fixtureServer.ts';
import { runAudit } from '../src/audit.ts';
import { renderHtml } from '../src/report/html.ts';
import { renderPdf } from '../src/report/pdf.ts';
import { impactFor } from '../src/report/impact.ts';
import type { AuditResult } from '../src/types.ts';

let server: Server;
let result: AuditResult;
const out = mkdtempSync(join(tmpdir(), 'wd-'));

before(async () => {
  const fx = await startFixture();
  server = fx.server;
  result = await runAudit({ url: fx.url, allowPrivate: true, outDir: out, maxPages: 10 });
});
after(() => server.close());

const has = (rule: string, path?: string) => result.findings.some((f) => f.rule === rule && (!path || new URL(f.pageUrl).pathname === path));

test('crawls each distinct page once ("/" and "/index.html" are the same)', () => {
  const paths = result.pages.map((p) => new URL(p.url).pathname).sort();
  assert.deepEqual(paths, ['/', '/contact.html', '/menu.html']);
});

test('finds every planted static defect', () => {
  const expected: [string, string][] = [
    ['broken-internal-link', '/'],
    ['broken-internal-link', '/contact.html'],
    ['broken-script', '/'],
    ['broken-stylesheet', '/contact.html'],
    ['missing-image', '/'],
    ['heavy-image', '/'],
    ['axe:image-alt', '/'],
    ['axe:html-has-lang', '/'],
    ['axe:button-name', '/contact.html'],
    ['axe:meta-viewport', '/contact.html'],
    ['no-viewport', '/menu.html'],
    ['fixed-width-layout', '/menu.html'],
    ['missing-meta-description', '/'],
    ['missing-h1', '/menu.html'],
    ['placeholder-text', '/menu.html'],
    ['spelling', '/'],
    ['spelling', '/menu.html'],
    ['slow-server', '/contact.html'],
    ['render-blocking-scripts', '/contact.html'],
    ['image-no-dimensions', '/contact.html'],
  ];
  for (const [rule, path] of expected) assert.ok(has(rule, path), `${rule} on ${path}`);
});

test('does not flag correctly spelled text, lorem ipsum words or Indian food names as typos', () => {
  const ev = result.findings.filter((f) => f.rule === 'spelling').map((f) => f.evidence).join('\n');
  assert.match(ev, /delicous → delicious/);
  assert.match(ev, /speciels → specials/);
  for (const w of ['ipsum', 'katli', 'bread', 'birthday']) assert.doesNotMatch(ev, new RegExp(`^${w}\\b`, 'm'), w);
});

test('no false positives on healthy items', () => {
  assert.equal(has('broken-internal-link', '/menu.html'), false);
  assert.equal(has('missing-title'), false);
  assert.equal(has('no-viewport', '/'), false);
});

test('every finding has a business-impact explanation', () => {
  for (const f of result.findings) {
    const i = impactFor(f);
    assert.ok(i.impact.length > 40 && i.fix.length > 10, f.rule);
  }
});

test('score reflects a badly broken site', () => {
  assert.ok(result.score > 10 && result.score < 60, String(result.score));
});

test('HTML report escapes page content and PDF renders', async () => {
  const evil = { ...result, findings: [{ ...result.findings[0], detail: '<script>alert(1)</script>', evidence: '<img src=x onerror=alert(1)>' }] };
  const html = renderHtml(evil, { business: '<b>Shop</b>' });
  assert.doesNotMatch(html, /<script>alert|<img src=x|<b>Shop<\/b>/);
  const pdf = join(out, 'r.pdf');
  await renderPdf(result, pdf);
  assert.equal(readFileSync(pdf).subarray(0, 4).toString(), '%PDF');
});
