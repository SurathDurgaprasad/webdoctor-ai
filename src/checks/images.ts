import { normalizeUrl } from '../crawler.js';
import type { AuditContext } from '../context.js';
import { THRESHOLDS } from '../rules.js';

function hasDimension(el: Element, name: 'width' | 'height'): boolean {
  if (el.getAttribute(name)?.trim()) return true;
  const style = (el as HTMLElement).style;
  return Boolean(style && style.getPropertyValue(name));
}

export function checkImages(ctx: AuditContext): void {
  for (const page of ctx.pages) {
    const doc = page.dom.window.document;
    for (const img of Array.from(doc.querySelectorAll('img'))) {
      const src = normalizeUrl(img.getAttribute('src') ?? '', page.result.url);
      const target = src ?? page.url;
      if (!img.hasAttribute('alt')) {
        ctx.findings.add('image-missing-alt', { url: target, foundOn: [page.url] });
      }
      if (!hasDimension(img, 'width') || !hasDimension(img, 'height')) {
        ctx.findings.add('image-missing-dimensions', { url: target, foundOn: [page.url] });
      }
    }
  }

  for (const res of ctx.resources.values()) {
    if (res.type !== 'image' || !res.result) continue;
    const r = res.result;
    if (r.error || r.status >= 400) {
      const detail = r.error ? (r.errorMessage ?? r.error) : `HTTP ${r.status}`;
      ctx.findings.add('image-broken', { url: res.url, detail, foundOn: res.foundOn });
    } else if (r.transferBytes > THRESHOLDS.imageMaxBytes) {
      ctx.findings.add('image-oversized', {
        url: res.url,
        detail: `${Math.round(r.transferBytes / 1024)} KB (aim for under ${Math.round(THRESHOLDS.imageMaxBytes / 1024)} KB)`,
        foundOn: res.foundOn,
      });
    }
  }
}
