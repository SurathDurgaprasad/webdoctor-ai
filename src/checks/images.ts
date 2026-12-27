import { selectorFor, snippet, type StaticCheck } from './context.ts';
import type { Finding } from '../types.ts';

const HEAVY_IMAGE_BYTES = 400 * 1024;

export const imageCheck: StaticCheck = async (page, doc, ctx) => {
  const findings: Finding[] = [];
  const imgs = Array.from(doc.querySelectorAll('img')) as HTMLImageElement[];
  await Promise.all(
    imgs.map(async (img) => {
      const src = img.getAttribute('src');
      if (!src) {
        findings.push({ rule: 'missing-image', category: 'images', severity: 'high', pageUrl: page.url, detail: 'Image has no src attribute', target: selectorFor(img), evidence: snippet(img) });
        return;
      }
      if (src.startsWith('data:')) return;
      const r = await ctx.resource(img.src);
      if (r.status === 0 || r.status >= 400) {
        findings.push({
          rule: 'missing-image',
          category: 'images',
          severity: 'high',
          pageUrl: page.url,
          detail: `Image ${img.src} returns ${r.status || r.error}`,
          target: img.src,
          evidence: snippet(img),
          reproduce: [`Open ${page.url}`, `Find ${selectorFor(img)}`, 'The image area shows a broken-image icon or blank space'],
        });
        return;
      }
      const size = Number(r.headers['content-length'] ?? 0) || r.body?.length || 0;
      if (size > HEAVY_IMAGE_BYTES) {
        findings.push({
          rule: 'heavy-image',
          category: 'performance',
          severity: size > 1024 * 1024 ? 'high' : 'medium',
          pageUrl: page.url,
          detail: `Image ${img.src} is ${(size / 1024).toFixed(0)} KB`,
          target: img.src,
          evidence: snippet(img),
        });
      }
      if (!img.hasAttribute('width') || !img.hasAttribute('height')) {
        findings.push({ rule: 'image-no-dimensions', category: 'layout', severity: 'low', pageUrl: page.url, detail: 'Image has no width/height, so the page jumps while it loads', target: selectorFor(img), evidence: snippet(img) });
      }
    }),
  );
  return findings;
};
