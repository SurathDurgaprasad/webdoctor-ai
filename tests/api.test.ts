import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createWebServer, configFromEnv, isAllowedOrigin, PAGES_ORIGIN, type WebServer } from '../src/server.js';
import type { Report } from '../src/types.js';

const FAKE_KEY = 'sk-ant-api03-TESTONLY-not-a-real-key-0000000000000000';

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
    scores: { overall: 74, links: 100, images: 100, speed: 85, seo: 30, security: 67, accessibility: 100 },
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

describe('origins allowed to call the API', () => {
  it('allows GitHub Pages, localhost and configured extras only', () => {
    expect(isAllowedOrigin(PAGES_ORIGIN)).toBe(true);
    expect(isAllowedOrigin('http://localhost:5173')).toBe(true);
    expect(isAllowedOrigin('http://127.0.0.1:7860')).toBe(true);
    expect(isAllowedOrigin('https://evil.example')).toBe(false);
    expect(isAllowedOrigin('https://surathdurgaprasad.github.io.evil.example')).toBe(false);
    expect(isAllowedOrigin('http://localhost.evil.example')).toBe(false);
    expect(isAllowedOrigin(undefined)).toBe(false);
    expect(isAllowedOrigin('https://my.site', ['https://my.site'])).toBe(true);
  });
});

describe('JSON API for the static front end', () => {
  let web: WebServer;
  let base: string;
  let dir: string;
  const logs: string[] = [];
  const orig = { log: console.log, error: console.error, warn: console.warn };

  beforeAll(async () => {
    for (const k of ['log', 'error', 'warn'] as const) {
      console[k] = (...args: unknown[]) => {
        logs.push(args.map(String).join(' '));
      };
    }
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'webdoctor-api-'));
    web = createWebServer({
      ...configFromEnv({}),
      dataDir: dir,
      ratePerHour: 50,
      siteDir: path.resolve('site'),
      resolve: async () => ['93.184.215.14'],
      runAudit: async (url) => fakeReport(url),
      writePdf: async (_r, _h, out) => fs.writeFileSync(out, '%PDF-1.4 fake'),
    });
    await new Promise<void>((r) => web.server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(web.server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    Object.assign(console, orig);
    await new Promise((r) => web.server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const fromPages = { origin: PAGES_ORIGIN, 'x-anthropic-key': FAKE_KEY };

  it('answers the health check with CORS for GitHub Pages', async () => {
    const res = await fetch(`${base}/api/health`, { headers: fromPages });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe(PAGES_ORIGIN);
    expect((await res.json()).service).toBe('webdoctor');
  });

  it('gives no CORS header to other origins', async () => {
    const res = await fetch(`${base}/api/health`, { headers: { origin: 'https://evil.example' } });
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('allows the X-Anthropic-Key header in a preflight from Pages', async () => {
    const res = await fetch(`${base}/api/audit`, {
      method: 'OPTIONS',
      headers: { origin: PAGES_ORIGIN, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type, x-anthropic-key' },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-headers')).toMatch(/x-anthropic-key/);
    const denied = await fetch(`${base}/api/audit`, { method: 'OPTIONS', headers: { origin: 'https://evil.example' } });
    expect(denied.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('queues a check, reports progress and serves report.json with CORS', async () => {
    const res = await fetch(`${base}/api/audit`, {
      method: 'POST',
      headers: { ...fromPages, 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9' },
      body: JSON.stringify({ url: 'https://www.example.com' }),
    });
    expect(res.status).toBe(202);
    const job = await res.json();
    expect(job.id).toMatch(/^[0-9a-f-]{36}$/);
    await web.idle();
    const done = await (await fetch(`${base}/api/jobs/${job.id}`, { headers: fromPages })).json();
    expect(done.state).toBe('done');
    expect(done.score).toBe(74);
    expect(done.files.json).toBe(`/jobs/${job.id}/report.json`);
    const json = await fetch(base + done.files.json, { headers: fromPages });
    expect(json.headers.get('access-control-allow-origin')).toBe(PAGES_ORIGIN);
    expect((await json.json()).scores.overall).toBe(74);
  });

  it('returns plain JSON errors for bad input and unknown jobs', async () => {
    const bad = await fetch(`${base}/api/audit`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: 'http://127.0.0.1:22/' }) });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toMatch(/private or local address/);
    const notJson = await fetch(`${base}/api/audit`, { method: 'POST', body: 'url=https://www.example.com' });
    expect(notJson.status).toBe(400);
    const missing = await fetch(`${base}/api/jobs/00000000-0000-0000-0000-000000000000`);
    expect(missing.status).toBe(404);
  });

  it('never echoes or logs a Claude key sent to it', async () => {
    const bodies: string[] = [];
    for (const [p, init] of [
      ['/api/health', {}],
      ['/api/audit', { method: 'POST', body: '{"url":' }],
      ['/api/jobs/nope', {}],
      ['/', {}],
      ['/app/', {}],
    ] as const) {
      const res = await fetch(base + p, { ...init, headers: fromPages });
      bodies.push(JSON.stringify([...res.headers]), await res.text());
    }
    expect(bodies.join('\n')).not.toContain(FAKE_KEY);
    expect(logs.join('\n')).not.toContain(FAKE_KEY);
  });

  it('serves the static front end at /app/ with a CSP, and nothing else from site/', async () => {
    const res = await fetch(`${base}/app/`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toContain('connect-src');
    expect(await res.text()).toContain('id="key-dialog"');
    expect((await fetch(`${base}/app/plan.js`)).headers.get('content-type')).toMatch(/javascript/);
    expect((await fetch(`${base}/app/..%2Fpackage.json`)).status).toBe(404);
    expect((await fetch(`${base}/app/secret.txt`)).status).toBe(404);
    const home = await (await fetch(`${base}/`)).text();
    expect(home).toContain('href="/app/"');
  });
});
