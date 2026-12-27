import { selectorFor, snippet, type StaticCheck } from './context.ts';
import type { Finding } from '../types.ts';

/** Broken internal/external links, plus stylesheets and scripts that fail to load. */
export const linkCheck: StaticCheck = async (page, doc, ctx) => {
  const findings: Finding[] = [];
  const anchors = Array.from(doc.querySelectorAll('a[href]')) as HTMLAnchorElement[];
  const jobs = anchors
    .filter((a) => /^https?:/.test(a.href))
    .map(async (a) => {
      const target = a.href.split('#')[0];
      const r = await ctx.resource(target);
      if (r.status === 0 || r.status >= 400) {
        const internal = target.startsWith(ctx.origin);
        findings.push({
          rule: internal ? 'broken-internal-link' : 'broken-external-link',
          category: 'links',
          severity: internal ? 'high' : 'medium',
          pageUrl: page.url,
          detail: `Link "${(a.textContent ?? '').trim() || target}" returns ${r.status || r.error || 'no response'}`,
          target,
          evidence: snippet(a),
          reproduce: [`Open ${page.url}`, `Click the link "${(a.textContent ?? '').trim()}" (${selectorFor(a)})`, `Observe ${r.status ? 'HTTP ' + r.status : 'the connection fails'}`],
        });
      }
    });

  const assets: { el: Element; url: string; kind: 'stylesheet' | 'script' }[] = [];
  for (const l of Array.from(doc.querySelectorAll('link[rel~="stylesheet"][href]')) as HTMLLinkElement[]) assets.push({ el: l, url: l.href, kind: 'stylesheet' });
  for (const s of Array.from(doc.querySelectorAll('script[src]')) as HTMLScriptElement[]) assets.push({ el: s, url: s.src, kind: 'script' });
  const assetJobs = assets
    .filter((a) => /^https?:/.test(a.url))
    .map(async ({ el, url, kind }) => {
      const r = await ctx.resource(url);
      if (r.status === 0 || r.status >= 400) {
        findings.push({
          rule: kind === 'script' ? 'broken-script' : 'broken-stylesheet',
          category: 'stability',
          severity: 'high',
          pageUrl: page.url,
          detail: `${kind === 'script' ? 'Script' : 'Stylesheet'} ${url} returns ${r.status || r.error}`,
          target: url,
          evidence: snippet(el),
        });
      }
    });
  await Promise.all([...jobs, ...assetJobs]);
  return findings;
};
