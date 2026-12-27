import { selectorFor, snippet, type StaticCheck } from './context.ts';
import type { Finding } from '../types.ts';

const FIXED_WIDTH_PX = 600;

/** Static mobile-readiness heuristics. The browser engine adds real overflow and overlap detection. */
export const mobileCheck: StaticCheck = (page, doc) => {
  const findings: Finding[] = [];
  const vp = doc.querySelector('meta[name="viewport"]');
  if (!vp) {
    findings.push({ rule: 'no-viewport', category: 'mobile', severity: 'high', pageUrl: page.url, detail: 'No <meta name="viewport"> tag: phones render the desktop layout zoomed out' });
  }
  // Disabled zoom is reported by axe-core (meta-viewport rule).

  for (const el of Array.from(doc.querySelectorAll('[style*="width"], table[width], img[width], div[width]'))) {
    const style = el.getAttribute('style') ?? '';
    const m = /(?:^|;)\s*(?:min-)?width\s*:\s*(\d+)px/i.exec(style);
    const attr = Number(el.getAttribute('width') ?? 0);
    const px = m ? Number(m[1]) : el.tagName === 'IMG' ? 0 : attr;
    if (px >= FIXED_WIDTH_PX) {
      findings.push({ rule: 'fixed-width-layout', category: 'mobile', severity: 'medium', pageUrl: page.url, detail: `Element is fixed at ${px}px wide, wider than a phone screen (~375px)`, target: selectorFor(el), evidence: snippet(el) });
    }
  }
  for (const st of Array.from(doc.querySelectorAll('style'))) {
    const re = /([^{}]+)\{[^}]*?(?<![-\w])(?:min-)?width\s*:\s*(\d{3,})px/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(st.textContent ?? ''))) {
      const sel = m[1].trim();
      if (Number(m[2]) >= FIXED_WIDTH_PX && !sel.startsWith('@')) {
        findings.push({ rule: 'fixed-width-layout', category: 'mobile', severity: 'medium', pageUrl: page.url, detail: `CSS rule "${sel}" fixes width at ${m[2]}px`, target: sel, evidence: m[0].replace(/\s+/g, ' ').slice(0, 160) });
      }
    }
  }
  return findings;
};
