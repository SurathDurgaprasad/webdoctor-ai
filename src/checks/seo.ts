import type { AuditContext } from '../context.js';
import { THRESHOLDS } from '../rules.js';

export function checkSeo(ctx: AuditContext): void {
  for (const page of ctx.pages) {
    const doc = page.dom.window.document;
    const url = page.url;

    const title = doc.querySelector('head > title, title')?.textContent?.trim() ?? '';
    if (!title) ctx.findings.add('seo-title-missing', { url });
    else if (title.length > THRESHOLDS.titleMax || title.length < THRESHOLDS.titleMin) {
      ctx.findings.add('seo-title-length', { url, detail: `${title.length} characters: "${title}"` });
    }

    const desc = doc.querySelector('meta[name="description" i]')?.getAttribute('content')?.trim();
    if (!desc) ctx.findings.add('seo-meta-description-missing', { url });

    const h1s = doc.querySelectorAll('h1').length;
    if (h1s === 0) ctx.findings.add('seo-h1-missing', { url });
    else if (h1s > 1) ctx.findings.add('seo-h1-multiple', { url, detail: `${h1s} h1 headings` });

    if (!doc.querySelector('link[rel~="canonical" i][href]')) ctx.findings.add('seo-canonical-missing', { url });

    if (!doc.documentElement.getAttribute('lang')?.trim()) ctx.findings.add('seo-lang-missing', { url });

    // Ported from the cloud build's mobile check: phones need a viewport tag.
    if (!doc.querySelector('meta[name="viewport" i][content]')) ctx.findings.add('seo-viewport-missing', { url });

    const robotsMeta = Array.from(doc.querySelectorAll('meta[name="robots" i], meta[name="googlebot" i]'))
      .map((m) => m.getAttribute('content') ?? '')
      .join(',');
    const robotsHeader = page.result.headers['x-robots-tag'] ?? '';
    if (/noindex/i.test(robotsMeta) || /noindex/i.test(robotsHeader)) {
      ctx.findings.add('seo-noindex', { url, detail: robotsMeta ? `meta robots="${robotsMeta}"` : `X-Robots-Tag: ${robotsHeader}` });
    }

    const missingOg = ['og:title', 'og:description', 'og:image'].filter(
      (p) => !doc.querySelector(`meta[property="${p}"][content]`)?.getAttribute('content')?.trim(),
    );
    if (missingOg.length) ctx.findings.add('seo-og-missing', { url, detail: `Missing ${missingOg.join(', ')}` });
  }

  if (ctx.sitemap) {
    const r = ctx.sitemap.result;
    const body = r.body.toString('utf8');
    if (r.error || r.status !== 200 || !/<(urlset|sitemapindex)/i.test(body)) {
      ctx.findings.add('seo-sitemap-missing', {
        url: ctx.sitemap.url,
        detail: r.error ? (r.errorMessage ?? r.error) : r.status !== 200 ? `HTTP ${r.status}` : 'Not a valid XML sitemap',
      });
    }
  }
}
