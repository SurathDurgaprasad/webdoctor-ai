import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createWebServer, configFromEnv, type ServerConfig, type WebServer } from '../src/server.js';
import { runAudit } from '../src/audit.js';
import { startFixtureServer, type FixtureServer } from './helpers/fixture-server.js';
import { CLEAN_SITE } from './helpers/paths.js';
import type { Report } from '../src/types.js';

function fakeReport(target: string): Report {
  const now = new Date().toISOString();
  return {
    schemaVersion: '1.0',
    tool: { name: 'webdoctor', version: 'test' },
    target,
    startedAt: now,
    finishedAt: now,
    durationMs: 5,
    options: { maxPages: 10, timeoutMs: 1000, checkLinks: true, checkExternal: true, userAgent: 'test' },
    pages: [{ url: target, status: 200, timeMs: 3, htmlBytes: 100, totalBytes: 100, requests: 1, title: 'Home' }],
    skippedByRobots: [],
    scores: { overall: 87, links: 100, images: 100, speed: 85, seo: 70, security: 67, accessibility: 100 },
    summary: { critical: 0, high: 1, medium: 0, low: 0, info: 0, total: 1 },
    findings: [
      {
        id: 'F001',
        ruleId: 'seo-title-missing',
        category: 'seo',
        severity: 'high',
        title: 'Pages without a title',
        why: 'Search engines show the title as the blue link in results.',
        fix: 'Give every page a short, unique <title>.',
        affected: [{ url: target }],
      },
    ],
    accessibilityEngine: 'builtin',
  };
}

async function start(cfg: Partial<ServerConfig>): Promise<{ web: WebServer; base: string; dir: string }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'webdoctor-server-'));
  const web = createWebServer({ ...configFromEnv({}), dataDir: dir, ...cfg });
  await new Promise<void>((r) => web.server.listen(0, '127.0.0.1', r));
  return { web, base: `http://127.0.0.1:${(web.server.address() as AddressInfo).port}`, dir };
}

const post = (base: string, url: string, headers: Record<string, string> = {}) =>
  fetch(`${base}/audit`, { method: 'POST', body: new URLSearchParams({ url }), redirect: 'manual', headers });

describe('web server with a fake audit', () => {
  let ctx: Awaited<ReturnType<typeof start>>;
  const audited: { url: string; blockPrivate?: boolean }[] = [];

  beforeAll(async () => {
    ctx = await start({
      ratePerHour: 2,
      resolve: async () => ['93.184.215.14'],
      runAudit: async (url, opts) => {
        audited.push({ url, blockPrivate: opts.blockPrivate });
        return fakeReport(url);
      },
      writePdf: async (_r, _h, out) => fs.writeFileSync(out, '%PDF-1.4 fake'),
    });
  });
  afterAll(async () => {
    await new Promise((r) => ctx.web.server.close(r));
    fs.rmSync(ctx.dir, { recursive: true, force: true });
  });

  it('serves the form and a health check with safe headers', async () => {
    const home = await fetch(ctx.base + '/');
    expect(home.status).toBe(200);
    expect(home.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await home.text()).toContain('name="url"');
    const health = await fetch(ctx.base + '/healthz');
    expect(await health.text()).toBe('ok');
  });

  it('rejects private addresses and bad input with a plain message', async () => {
    const res = await post(ctx.base, 'http://127.0.0.1:22/');
    expect(res.status).toBe(400);
    expect(await res.text()).toMatch(/private or local address/);
    expect((await post(ctx.base, 'javascript:alert(1)')).status).toBe(400);
  });

  it('queues an audit, then serves the HTML, JSON and PDF reports', async () => {
    const res = await post(ctx.base, 'https://www.example.com', { 'x-forwarded-for': '203.0.113.1' });
    expect(res.status).toBe(303);
    const loc = res.headers.get('location')!;
    expect(loc).toMatch(/^\/jobs\/[0-9a-f-]{36}$/);
    await ctx.web.idle();
    const status = await (await fetch(ctx.base + loc)).text();
    expect(status).toContain('87/100');
    const html = await fetch(`${ctx.base}${loc}/report.html`);
    expect(html.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(await html.text()).toContain('data-score="87"');
    const json = await (await fetch(`${ctx.base}${loc}/report.json`)).json();
    expect(json.scores.overall).toBe(87);
    const pdf = await fetch(`${ctx.base}${loc}/report.pdf`);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    expect(audited.at(-1)).toEqual({ url: 'https://www.example.com/', blockPrivate: true });
  });

  it('does not serve other files from the job folder', async () => {
    const id = [...ctx.web.jobs.keys()][0];
    expect((await fetch(`${ctx.base}/jobs/${id}/..%2F..%2Fpackage.json`)).status).toBe(404);
    expect((await fetch(`${ctx.base}/jobs/${id}/other.txt`)).status).toBe(404);
  });

  it('rate-limits each client', async () => {
    const ip = { 'x-forwarded-for': '198.51.100.7' };
    expect((await post(ctx.base, 'https://www.example.com', ip)).status).toBe(303);
    expect((await post(ctx.base, 'https://www.example.com', ip)).status).toBe(303);
    expect((await post(ctx.base, 'https://www.example.com', ip)).status).toBe(429);
    await ctx.web.idle();
  });
});

describe('web server with the real audit', () => {
  let site: FixtureServer;
  let ctx: Awaited<ReturnType<typeof start>>;

  beforeAll(async () => {
    site = await startFixtureServer(CLEAN_SITE, { https: false });
    ctx = await start({ allowPrivate: true, writePdf: async (_r, _h, out) => fs.writeFileSync(out, '%PDF-1.4 fake') });
  });
  afterAll(async () => {
    await new Promise((r) => ctx.web.server.close(r));
    await site?.close();
    fs.rmSync(ctx.dir, { recursive: true, force: true });
  });

  it('audits the clean fixture end to end', async () => {
    const res = await post(ctx.base, site.origin + '/');
    expect(res.status).toBe(303);
    await ctx.web.idle();
    const job = [...ctx.web.jobs.values()][0];
    expect(job.state).toBe('done');
    const json = JSON.parse(fs.readFileSync(path.join(ctx.dir, job.id, 'report.json'), 'utf8'));
    expect(json.pages.length).toBe(3);
  });
});

describe('runAudit with blockPrivate', () => {
  it('refuses to crawl a loopback site', async () => {
    const site = await startFixtureServer(CLEAN_SITE, { https: false });
    try {
      const report = await runAudit(site.origin + '/', { blockPrivate: true, timeoutMs: 2000 });
      expect(report.pages.length).toBe(0);
      expect(report.findings.map((f) => f.ruleId)).toContain('site-start-page-failed');
    } finally {
      await site.close();
    }
  });
});
