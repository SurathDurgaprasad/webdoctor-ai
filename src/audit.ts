import { createRequire } from 'node:module';
import { crawl, mapPool } from './crawler.js';
import { fetchUrl, type FetchOptions, type FetchResult } from './http.js';
import { isAllowed } from './robots.js';
import { FindingCollector, type AuditContext, type ResourceInfo } from './context.js';
import { checkLinks } from './checks/links.js';
import { checkImages } from './checks/images.js';
import { checkSpeed, pageWeight } from './checks/speed.js';
import { checkSeo } from './checks/seo.js';
import { checkSecurity } from './checks/security.js';
import { checkAccessibility } from './checks/accessibility.js';
import { scoreReport } from './scoring.js';
import { SEVERITIES, type AuditOptions, type Report } from './types.js';

const require = createRequire(import.meta.url);
export const VERSION: string = (require('../package.json') as { version: string }).version;

export const DEFAULT_USER_AGENT = `webdoctor/${VERSION} (+site audit)`;

export async function runAudit(targetUrl: string, options: AuditOptions = {}): Promise<Report> {
  const started = new Date();
  const maxPages = options.maxPages ?? 20;
  const timeoutMs = options.timeoutMs ?? 10000;
  const concurrency = options.concurrency ?? 6;
  const checkLinksOpt = options.checkLinks ?? true;
  const checkExternal = options.checkExternal ?? true;
  const userAgent = options.userAgent ?? process.env.WEBDOCTOR_USER_AGENT ?? DEFAULT_USER_AGENT;
  const fetchOpts: FetchOptions = { timeoutMs, insecureTls: options.insecureTls, userAgent, blockPrivate: options.blockPrivate };
  const progress = options.onProgress;

  const result = await crawl(targetUrl, { maxPages, concurrency, fetch: fetchOpts, onProgress: progress });
  const { origin } = result;

  const sameOriginAllowed = (url: string) => {
    const u = new URL(url);
    if (u.origin !== origin) return true;
    return isAllowed(result.robots, u.pathname + u.search, userAgent);
  };
  const shouldFetch = (url: string) => (checkExternal || new URL(url).origin === origin) && sameOriginAllowed(url);

  // Sub-resources (images, scripts, styles...) - fetched with GET so we know their size.
  const resources = new Map<string, ResourceInfo>();
  for (const page of result.pages) {
    for (const r of page.resources) {
      const info = resources.get(r.url) ?? { url: r.url, type: r.type, foundOn: [] };
      if (!info.foundOn.includes(page.url)) info.foundOn.push(page.url);
      resources.set(r.url, info);
    }
  }
  const resourceCache = new Map<string, Promise<FetchResult>>();
  const getOnce = (url: string, method: 'GET' | 'HEAD') => {
    const key = `${method} ${url}`;
    const known = result.cache.get(url);
    if (known) return Promise.resolve(known);
    if (!resourceCache.has(key)) resourceCache.set(key, fetchUrl(url, { ...fetchOpts, method }));
    return resourceCache.get(key)!;
  };
  progress?.(`Checking ${resources.size} images, scripts and styles`);
  await mapPool([...resources.values()].filter((r) => shouldFetch(r.url)), concurrency, async (info) => {
    info.result = await getOnce(info.url, 'GET');
  });

  // Links.
  const linkRefs = new Map<string, string[]>();
  for (const page of result.pages) {
    for (const link of page.links) {
      const list = linkRefs.get(link) ?? [];
      if (!list.includes(page.url)) list.push(page.url);
      linkRefs.set(link, list);
    }
  }
  const linkResults = new Map<string, FetchResult>();
  if (checkLinksOpt) {
    const targets = [...linkRefs.keys()].filter(shouldFetch);
    progress?.(`Checking ${targets.length} links`);
    await mapPool(targets, concurrency, async (url) => {
      let res = await getOnce(url, 'HEAD');
      if (!res.error && (res.status === 405 || res.status === 501 || res.status === 403)) res = await getOnce(url, 'GET');
      linkResults.set(url, res);
    });
  }

  // Sitemap: from robots.txt if declared, otherwise /sitemap.xml.
  const sitemapUrl = result.robots.sitemaps[0] ? new URL(result.robots.sitemaps[0], origin).href : `${origin}/sitemap.xml`;
  const sitemapResult = await fetchUrl(sitemapUrl, { ...fetchOpts, method: 'GET' });

  const ctx: AuditContext = {
    crawl: result,
    pages: result.pages,
    resources,
    linkRefs,
    linkResults,
    sitemap: { url: sitemapUrl, result: sitemapResult },
    findings: new FindingCollector(),
    checkExternal,
  };

  progress?.('Running checks');
  if (result.pages.length === 0) {
    const start = result.cache.get(result.startUrl);
    const detail = !start
      ? 'Blocked by robots.txt'
      : start.error
        ? (start.errorMessage ?? start.error)
        : start.status !== 200
          ? `HTTP ${start.status}`
          : `Not an HTML page (${start.headers['content-type'] ?? 'unknown type'})`;
    ctx.findings.add('site-start-page-failed', { url: result.startUrl, detail });
  }
  checkLinks(ctx);
  checkImages(ctx);
  checkSpeed(ctx);
  checkSeo(ctx);
  checkSecurity(ctx);
  const accessibilityEngine = await checkAccessibility(ctx);

  const findings = ctx.findings.list();
  const summary = Object.fromEntries(SEVERITIES.map((s) => [s, findings.filter((f) => f.severity === s).length])) as Report['summary'];
  summary.total = findings.length;

  const pages = result.pages.map((p) => {
    const w = pageWeight(ctx, p.url);
    const title = p.dom.window.document.title.trim();
    return {
      url: p.url,
      status: p.result.status,
      timeMs: p.result.timeMs,
      htmlBytes: p.result.transferBytes,
      totalBytes: w.totalBytes,
      requests: w.requests,
      ...(title ? { title } : {}),
    };
  });

  for (const p of result.pages) p.dom.window.close();
  const finished = new Date();

  return {
    schemaVersion: '1.0',
    tool: { name: 'webdoctor', version: VERSION },
    target: result.startUrl,
    startedAt: started.toISOString(),
    finishedAt: finished.toISOString(),
    durationMs: finished.getTime() - started.getTime(),
    options: { maxPages, timeoutMs, checkLinks: checkLinksOpt, checkExternal, userAgent },
    pages,
    skippedByRobots: result.skippedByRobots,
    scores: scoreReport(findings),
    summary,
    findings,
    accessibilityEngine,
  };
}
