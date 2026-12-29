import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startFixtureServer, type FixtureServer } from './helpers/fixture-server.js';
import { CLEAN_SITE } from './helpers/paths.js';
import { runAudit } from '../src/audit.js';
import type { Report } from '../src/types.js';

let server: FixtureServer;
let report: Report;

beforeAll(async () => {
  server = await startFixtureServer(CLEAN_SITE, { https: true });
  report = await runAudit(server.origin + '/', { maxPages: 20, timeoutMs: 3000, insecureTls: true, concurrency: 6 });
});

afterAll(async () => {
  await server?.close();
});

describe('clean fixture', () => {
  it('crawls all three pages', () => {
    expect(report.pages.map((p) => new URL(p.url).pathname).sort()).toEqual(['/', '/about.html', '/contact.html']);
  });

  it('scores at least 90 in every category', () => {
    for (const cat of ['links', 'images', 'speed', 'seo', 'security', 'accessibility'] as const) {
      expect(report.scores[cat], `${cat}: ${JSON.stringify(report.findings.filter((f) => f.category === cat).map((f) => f.ruleId))}`).toBeGreaterThanOrEqual(90);
    }
    expect(report.scores.overall).toBeGreaterThanOrEqual(95);
  });

  it('has no critical or high findings', () => {
    const serious = report.findings.filter((f) => f.severity === 'critical' || f.severity === 'high');
    expect(serious.map((f) => f.ruleId)).toEqual([]);
  });
});
