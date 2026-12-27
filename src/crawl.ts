import { createHash } from 'node:crypto';
import { JSDOM } from 'jsdom';
import { fetchPage, loadRobots, type FetchOpts } from './fetcher.ts';
import type { FetchedPage } from './types.ts';

/** Breadth-first, same-origin crawl that respects robots.txt and a page budget. */
export async function crawl(start: string, maxPages: number, opts: FetchOpts): Promise<FetchedPage[]> {
  const origin = new URL(start).origin;
  const allowed = await loadRobots(origin, opts);
  const queue = [normalise(start)];
  const seen = new Set(queue);
  const pages: FetchedPage[] = [];
  const bodies = new Set<string>();
  while (queue.length && pages.length < maxPages) {
    const url = queue.shift()!;
    if (!allowed(new URL(url).pathname)) continue;
    const page = await fetchPage(url, opts);
    const type = page.headers['content-type'] ?? '';
    if (page.status !== 200 || !type.includes('html')) {
      if (pages.length === 0) pages.push(page); // keep a failing start page so it is reported
      continue;
    }
    // "/" and "/index.html" usually serve the same document: audit it once.
    const hash = createHash('sha1').update(page.html).digest('hex');
    if (bodies.has(hash)) continue;
    bodies.add(hash);
    pages.push(page);
    const doc = new JSDOM(page.html, { url: page.url }).window.document;
    for (const a of Array.from(doc.querySelectorAll('a[href]'))) {
      const href = (a as HTMLAnchorElement).href;
      if (!href.startsWith(origin)) continue;
      const n = normalise(href);
      if (!seen.has(n) && !/\.(pdf|zip|jpe?g|png|gif|svg|webp|mp4)$/i.test(n)) {
        seen.add(n);
        queue.push(n);
      }
    }
  }
  return pages;
}

export function normalise(u: string): string {
  const url = new URL(u);
  url.hash = '';
  return url.toString();
}
