import type { AuditContext } from '../context.js';
import type { FetchResult } from '../http.js';
import { THRESHOLDS } from '../rules.js';

const TEXTUAL = /text\/|javascript|json|xml|svg/i;

function isCompressible(r: FetchResult): boolean {
  return TEXTUAL.test(r.headers['content-type'] ?? '');
}

function hasCachePolicy(r: FetchResult): boolean {
  const cc = (r.headers['cache-control'] ?? '').toLowerCase();
  const maxAge = /max-age=(\d+)/.exec(cc);
  if (maxAge && Number(maxAge[1]) > 0 && !cc.includes('no-store')) return true;
  if (cc.includes('immutable')) return true;
  return Boolean(r.headers['expires']);
}

export function pageWeight(ctx: AuditContext, pageUrl: string): { totalBytes: number; requests: number } {
  const page = ctx.pages.find((p) => p.url === pageUrl);
  if (!page) return { totalBytes: 0, requests: 0 };
  let total = page.result.transferBytes;
  for (const r of page.resources) total += ctx.resources.get(r.url)?.result?.transferBytes ?? 0;
  return { totalBytes: total, requests: 1 + page.resources.length };
}

function kb(n: number): string {
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`;
}

export function checkSpeed(ctx: AuditContext): void {
  const origin = ctx.crawl.origin;
  for (const page of ctx.pages) {
    const r = page.result;
    if (r.timeMs > THRESHOLDS.slowResponseMs) {
      ctx.findings.add('speed-slow-response', { url: page.url, detail: `${r.timeMs} ms (aim for under ${THRESHOLDS.slowResponseMs} ms)` });
    }
    const { totalBytes, requests } = pageWeight(ctx, page.url);
    if (totalBytes > THRESHOLDS.pageMaxBytes) {
      ctx.findings.add('speed-heavy-page', { url: page.url, detail: `${kb(totalBytes)} in total (aim for under ${kb(THRESHOLDS.pageMaxBytes)})` });
    }
    if (requests > THRESHOLDS.maxRequests) {
      ctx.findings.add('speed-many-requests', { url: page.url, detail: `${requests} files (aim for ${THRESHOLDS.maxRequests} or fewer)` });
    }
    const doc = page.dom.window.document;
    for (const s of Array.from(doc.head?.querySelectorAll('script[src]') ?? [])) {
      const type = (s.getAttribute('type') ?? '').toLowerCase();
      if (s.hasAttribute('async') || s.hasAttribute('defer') || type === 'module') continue;
      ctx.findings.add('speed-render-blocking-script', { url: page.url, detail: `<script src="${s.getAttribute('src')}">` });
    }
    if (!r.contentEncoding && r.body.length > THRESHOLDS.compressMinBytes) {
      ctx.findings.add('speed-no-compression', { url: page.url, detail: `${kb(r.body.length)} sent uncompressed` });
    }
  }

  for (const res of ctx.resources.values()) {
    const r = res.result;
    if (!r || r.error || r.status !== 200) continue;
    if (new URL(res.url).origin !== origin) continue; // only judge files you control
    if (isCompressible(r) && !r.contentEncoding && r.body.length > THRESHOLDS.compressMinBytes) {
      ctx.findings.add('speed-no-compression', { url: res.url, detail: `${kb(r.body.length)} sent uncompressed`, foundOn: res.foundOn });
    }
    if ((res.type === 'image' || res.type === 'script' || res.type === 'stylesheet') && !hasCachePolicy(r)) {
      ctx.findings.add('speed-no-caching', { url: res.url, detail: 'No Cache-Control max-age or Expires header', foundOn: res.foundOn });
    }
  }
}
