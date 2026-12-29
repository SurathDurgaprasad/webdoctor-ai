import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startFixtureServer, type FixtureServer } from './helpers/fixture-server.js';
import { BROKEN_SITE } from './helpers/paths.js';
import { runAudit } from '../src/audit.js';
import type { Report, Finding } from '../src/types.js';
import { blockedAttempts } from './helpers/no-network.js';

const AUDIT_OPTS = { maxPages: 20, timeoutMs: 3000, insecureTls: true, concurrency: 6 };

let server: FixtureServer;
let report: Report;

function finding(ruleId: string): Finding {
  const found = report.findings.find((x) => x.ruleId === ruleId);
  if (!found) throw new Error(`Expected finding "${ruleId}". Got: ${report.findings.map((x) => x.ruleId).join(', ')}`);
  return found;
}

function affectedPaths(ruleId: string): string[] {
  return finding(ruleId).affected.map((a) => {
    try {
      const u = new URL(a.url);
      return u.origin === server.origin ? u.pathname : a.url;
    } catch {
      return a.url;
    }
  });
}

beforeAll(async () => {
  server = await startFixtureServer(BROKEN_SITE, { https: true });
  report = await runAudit(server.origin + '/', AUDIT_OPTS);
});

afterAll(async () => {
  await server?.close();
});

describe('broken fixture: crawling', () => {
  it('crawls the same-origin pages', () => {
    const paths = report.pages.map((p) => new URL(p.url).pathname);
    expect(paths).toEqual(expect.arrayContaining(['/', '/about.html', '/gallery.html', '/slowish.html']));
  });

  it('respects robots.txt and never visits /private/', () => {
    expect(report.pages.some((p) => p.url.includes('/private/'))).toBe(false);
    expect(report.skippedByRobots.some((u) => u.includes('/private/secret.html'))).toBe(true);
  });

  it('made no non-loopback network connections', () => {
    expect(blockedAttempts).toEqual([]);
  });
});

describe('broken fixture: links', () => {
  it('detects the 404 and 500 links', () => {
    expect(affectedPaths('link-broken')).toEqual(expect.arrayContaining(['/missing-page.html', '/server-error']));
  });
  it('reports the page each broken link was found on', () => {
    const entry = finding('link-broken').affected.find((a) => a.url.endsWith('/missing-page.html'));
    expect(entry?.detail).toMatch(/404/);
    expect(entry?.foundOn?.some((u) => new URL(u).pathname === '/')).toBe(true);
  });
  it('detects the link that times out', () => {
    expect(affectedPaths('link-timeout')).toContain('/slow-page.html');
  });
});

describe('broken fixture: images', () => {
  it('detects an image without alt text', () => {
    expect(affectedPaths('image-missing-alt')).toContain('/images/team.svg');
  });
  it('detects an oversized image', () => {
    expect(affectedPaths('image-oversized')).toContain('/images/huge.jpg');
  });
  it('detects an image without width/height', () => {
    expect(affectedPaths('image-missing-dimensions')).toContain('/images/team.svg');
  });
  it('detects broken image sources', () => {
    expect(affectedPaths('image-broken')).toEqual(expect.arrayContaining(['/images/nope.png', 'http://localhost:1/banner.png']));
  });
});

describe('broken fixture: speed', () => {
  it('detects a slow server response', () => {
    expect(affectedPaths('speed-slow-response')).toContain('/slowish.html');
  });
  it('detects a heavy page', () => {
    expect(affectedPaths('speed-heavy-page')).toContain('/');
  });
  it('detects a page with too many requests', () => {
    expect(affectedPaths('speed-many-requests')).toContain('/gallery.html');
  });
  it('detects a render-blocking script', () => {
    expect(affectedPaths('speed-render-blocking-script')).toContain('/');
  });
  it('detects missing compression', () => {
    expect(affectedPaths('speed-no-compression')).toEqual(expect.arrayContaining(['/', '/assets/app.js']));
  });
  it('detects missing caching headers on static files', () => {
    expect(affectedPaths('speed-no-caching')).toContain('/assets/app.js');
  });
});

describe('broken fixture: SEO', () => {
  it('detects a missing title', () => expect(affectedPaths('seo-title-missing')).toContain('/about.html'));
  it('detects a title that is too long', () => expect(affectedPaths('seo-title-length')).toContain('/'));
  it('detects a missing meta description', () =>
    expect(affectedPaths('seo-meta-description-missing')).toEqual(expect.arrayContaining(['/', '/about.html'])));
  it('detects multiple h1 headings', () => expect(affectedPaths('seo-h1-multiple')).toContain('/'));
  it('detects a missing h1 heading', () => expect(affectedPaths('seo-h1-missing')).toContain('/about.html'));
  it('detects a missing canonical link', () => expect(affectedPaths('seo-canonical-missing')).toContain('/'));
  it('detects a missing lang attribute', () => expect(affectedPaths('seo-lang-missing')).toContain('/'));
  it('detects a noindex robots meta tag', () => expect(affectedPaths('seo-noindex')).toContain('/about.html'));
  it('detects a missing sitemap.xml', () => expect(affectedPaths('seo-sitemap-missing')).toContain('/sitemap.xml'));
  it('detects missing Open Graph tags', () => expect(affectedPaths('seo-og-missing')).toContain('/'));
  it('detects pages without a viewport tag for phones', () =>
    expect(affectedPaths('seo-viewport-missing')).toEqual(expect.arrayContaining(['/', '/about.html'])));
});

describe('broken fixture: security', () => {
  it('detects a missing HSTS header', () => expect(affectedPaths('security-hsts-missing')).toContain('/'));
  it('detects a missing CSP header', () => expect(affectedPaths('security-csp-missing')).toContain('/'));
  it('detects a missing X-Content-Type-Options header', () => expect(affectedPaths('security-xcto-missing')).toContain('/'));
  it('detects missing clickjacking protection', () =>
    expect(affectedPaths('security-frame-protection-missing')).toContain('/'));
  it('detects a missing Referrer-Policy header', () =>
    expect(affectedPaths('security-referrer-policy-missing')).toContain('/'));
  it('detects mixed content', () => {
    const entry = finding('security-mixed-content').affected.find((a) => new URL(a.url).pathname === '/');
    expect(entry?.detail).toContain('http://localhost:1/banner.png');
  });
  it('detects cookies without security flags', () => {
    const entry = finding('security-cookie-flags').affected[0];
    expect(entry.detail).toMatch(/Secure/);
    expect(entry.detail).toMatch(/HttpOnly/);
    expect(entry.detail).toMatch(/SameSite/);
  });
});

describe('broken fixture: accessibility', () => {
  it('detects an image without alt (axe image-alt)', () => expect(affectedPaths('a11y-image-alt')).toContain('/'));
  it('detects a form field without a label', () => expect(affectedPaths('a11y-form-label')).toContain('/'));
  it('detects a missing page language', () => expect(affectedPaths('a11y-html-lang')).toContain('/'));
  it('detects a link without an accessible name', () => expect(affectedPaths('a11y-link-name')).toContain('/'));
  it('detects skipped heading levels', () => expect(affectedPaths('a11y-heading-order')).toContain('/'));
  it('detects low colour contrast', () => expect(affectedPaths('a11y-contrast')).toContain('/'));
  it('detects vague link text', () => expect(affectedPaths('a11y-link-text')).toContain('/'));
});

describe('broken fixture: findings quality', () => {
  it('every finding has a severity, plain-English why/fix and affected URLs', () => {
    for (const f of report.findings) {
      expect(['critical', 'high', 'medium', 'low', 'info']).toContain(f.severity);
      expect(f.why.length).toBeGreaterThan(30);
      expect(f.fix.length).toBeGreaterThan(20);
      expect(f.affected.length).toBeGreaterThan(0);
    }
  });
  it('scores the broken site low in every category', () => {
    for (const cat of ['links', 'images', 'speed', 'seo', 'security', 'accessibility'] as const) {
      expect(report.scores[cat], cat).toBeLessThan(75);
    }
  });
});

describe('broken fixture over plain HTTP', () => {
  let httpServer: FixtureServer;
  let httpReport: Report;
  beforeAll(async () => {
    httpServer = await startFixtureServer(BROKEN_SITE, { https: false });
    httpReport = await runAudit(httpServer.origin + '/', { ...AUDIT_OPTS, maxPages: 1, checkLinks: false });
  });
  afterAll(async () => {
    await httpServer?.close();
  });
  it('detects that the site is not served over HTTPS', () => {
    const f = httpReport.findings.find((x) => x.ruleId === 'security-no-https');
    expect(f?.severity).toBe('critical');
  });
});

describe('unreachable start page', () => {
  it('reports a critical finding when the start URL cannot be loaded', async () => {
    const r = await runAudit(server.origin + '/does-not-exist.html', { ...AUDIT_OPTS, maxPages: 1 });
    const f = r.findings.find((x) => x.ruleId === 'site-start-page-failed');
    expect(f?.severity).toBe('critical');
    expect(f?.affected[0].detail).toMatch(/404/);
    expect(r.scores.links).toBeLessThan(75);
  });
});
