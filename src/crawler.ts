import { JSDOM, VirtualConsole } from 'jsdom';
import { fetchUrl, type FetchOptions, type FetchResult } from './http.js';
import { isAllowed, parseRobots, type RobotsRules } from './robots.js';

export type ResourceType = 'image' | 'script' | 'stylesheet' | 'media' | 'iframe';

export interface PageResource {
  url: string;
  type: ResourceType;
}

export interface CrawledPage {
  url: string;
  result: FetchResult;
  html: string;
  dom: JSDOM;
  links: string[];
  resources: PageResource[];
}

export interface CrawlResult {
  origin: string;
  startUrl: string;
  robots: RobotsRules;
  robotsFound: boolean;
  pages: CrawledPage[];
  /** Every URL fetched so far (pages, failed pages). */
  cache: Map<string, FetchResult>;
  skippedByRobots: string[];
}

export function normalizeUrl(href: string, base: string): string | undefined {
  try {
    const u = new URL(href, base);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined;
    u.hash = '';
    return u.href;
  } catch {
    return undefined;
  }
}

export function isHtml(result: FetchResult): boolean {
  return /text\/html|application\/xhtml/i.test(result.headers['content-type'] ?? '');
}

export function extractFromDom(dom: JSDOM, pageUrl: string): { links: string[]; resources: PageResource[] } {
  const doc = dom.window.document;
  const links = new Set<string>();
  for (const a of Array.from(doc.querySelectorAll('a[href]'))) {
    const u = normalizeUrl(a.getAttribute('href') ?? '', pageUrl);
    if (u) links.add(u);
  }
  const resources = new Map<string, PageResource>();
  const add = (sel: string, attr: string, type: ResourceType) => {
    for (const el of Array.from(doc.querySelectorAll(sel))) {
      const u = normalizeUrl(el.getAttribute(attr) ?? '', pageUrl);
      if (u && !resources.has(u)) resources.set(u, { url: u, type });
    }
  };
  add('img[src]', 'src', 'image');
  add('script[src]', 'src', 'script');
  add('link[rel~="stylesheet"][href]', 'href', 'stylesheet');
  add('video[src], audio[src], source[src]', 'src', 'media');
  add('iframe[src]', 'src', 'iframe');
  return { links: [...links], resources: [...resources.values()] };
}

/** Run fn over items with at most `limit` in flight. */
export async function mapPool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

export interface CrawlOptions {
  maxPages: number;
  concurrency: number;
  fetch: FetchOptions;
  onProgress?: (msg: string) => void;
}

export async function crawl(startUrl: string, opts: CrawlOptions): Promise<CrawlResult> {
  const start = new URL(startUrl);
  start.hash = '';
  const origin = start.origin;
  const cache = new Map<string, FetchResult>();

  const robotsRes = await fetchUrl(`${origin}/robots.txt`, { ...opts.fetch, method: 'GET' });
  const robotsFound = robotsRes.status === 200 && !robotsRes.error;
  const robots = robotsFound ? parseRobots(robotsRes.body.toString('utf8')) : parseRobots('');

  const allowed = (url: string) => {
    const u = new URL(url);
    return isAllowed(robots, u.pathname + u.search, opts.fetch.userAgent);
  };

  const pages: CrawledPage[] = [];
  const seen = new Set<string>([start.href]);
  const skipped = new Set<string>();
  let queue: string[] = [];
  if (allowed(start.href)) queue.push(start.href);
  else skipped.add(start.href);
  const maxAttempts = opts.maxPages * 3;
  let attempts = 0;

  while (queue.length && pages.length < opts.maxPages && attempts < maxAttempts) {
    const wave = queue.slice(0, Math.min(opts.concurrency, maxAttempts - attempts));
    queue = queue.slice(wave.length);
    attempts += wave.length;
    const results = await mapPool(wave, opts.concurrency, async (url) => {
      opts.onProgress?.(`Fetching ${url}`);
      const res = await fetchUrl(url, { ...opts.fetch, method: 'GET' });
      cache.set(url, res);
      if (res.url !== url) cache.set(res.url, res);
      return { url, res };
    });
    for (const { url, res } of results) {
      if (pages.length >= opts.maxPages) break;
      if (res.error || res.status !== 200 || !isHtml(res)) continue;
      // A redirect to another origin is not part of this site.
      if (new URL(res.url).origin !== origin) continue;
      const html = res.body.toString('utf8');
      // A silent console: page/axe noise (e.g. "Not implemented: canvas") must not leak to our output.
      const dom = new JSDOM(html, { url: res.url, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
      const { links, resources } = extractFromDom(dom, res.url);
      pages.push({ url, result: res, html, dom, links, resources });
      for (const link of links) {
        if (new URL(link).origin !== origin || seen.has(link)) continue;
        seen.add(link);
        if (allowed(link)) queue.push(link);
        else skipped.add(link);
      }
    }
  }

  return { origin, startUrl: start.href, robots, robotsFound, pages, cache, skippedByRobots: [...skipped] };
}
