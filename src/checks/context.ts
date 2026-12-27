import { safeFetch, type FetchOpts, type FetchOutcome } from '../fetcher.ts';
import type { FetchedPage, Finding } from '../types.ts';

/** Shared state for one audit run: caches every sub-resource fetch so a link used on 20 pages is fetched once. */
export class AuditContext {
  readonly opts: FetchOpts;
  readonly origin: string;
  private cache = new Map<string, Promise<FetchOutcome>>();
  /** Words seen across the whole site, used to whitelist brand names for spelling. */
  readonly siteWordCounts = new Map<string, number>();

  constructor(origin: string, opts: FetchOpts) {
    this.origin = origin;
    this.opts = opts;
  }

  /** Fetch a resource once per run. External resources use HEAD first to stay polite. */
  resource(url: string): Promise<FetchOutcome> {
    let p = this.cache.get(url);
    if (!p) {
      const external = !url.startsWith(this.origin);
      p = (async () => {
        if (external) {
          const head = await safeFetch(url, this.opts, 'HEAD');
          if (head.status !== 405 && head.status !== 403 && head.status !== 0) return head;
        }
        return safeFetch(url, this.opts, 'GET');
      })();
      this.cache.set(url, p);
    }
    return p;
  }
}

export type StaticCheck = (page: FetchedPage, doc: Document, ctx: AuditContext) => Promise<Finding[]> | Finding[];

export function snippet(el: Element, max = 160): string {
  const html = el.outerHTML.replace(/\s+/g, ' ');
  return html.length > max ? html.slice(0, max) + '…' : html;
}

export function selectorFor(el: Element): string {
  if (el.id) return `#${el.id}`;
  const parts: string[] = [];
  let cur: Element | null = el;
  while (cur && cur.tagName !== 'HTML' && parts.length < 4) {
    let part = cur.tagName.toLowerCase();
    const parent: Element | null = cur.parentElement;
    if (parent) {
      const same = Array.from(parent.children).filter((c) => c.tagName === cur!.tagName);
      if (same.length > 1) part += `:nth-of-type(${same.indexOf(cur) + 1})`;
    }
    parts.unshift(part);
    cur = parent;
  }
  return parts.join(' > ');
}
