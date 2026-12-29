import { createRequire } from 'node:module';
import type { AuditContext } from '../context.js';
import { truncate } from '../context.js';
import type { CrawledPage } from '../crawler.js';
import { AXE_IMPACT_SEVERITY, AXE_RULE_MAP, THRESHOLDS } from '../rules.js';

const require = createRequire(import.meta.url);

let axeSource: string | undefined;
function loadAxe(): string | undefined {
  if (axeSource === undefined) {
    try {
      axeSource = (require('axe-core') as { source: string }).source;
    } catch {
      axeSource = '';
    }
  }
  return axeSource || undefined;
}

interface AxeNode {
  html: string;
  target: string[];
}
interface AxeViolation {
  id: string;
  impact?: string;
  help: string;
  description: string;
  helpUrl: string;
  nodes: AxeNode[];
}

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function runAxe(page: CrawledPage): Promise<AxeViolation[]> {
  const src = loadAxe();
  if (!src) throw new Error('axe-core not available');
  const win = page.dom.window as unknown as { eval(code: string): unknown; axe?: any; document: Document };
  if (!win.axe) win.eval(src);
  const results = await win.axe.run(win.document, {
    runOnly: { type: 'tag', values: AXE_TAGS },
    resultTypes: ['violations'],
    // Contrast needs real layout/canvas; jsdom has neither, so our own inline-style check covers it.
    rules: { 'color-contrast': { enabled: false } },
  });
  return results.violations as AxeViolation[];
}

// ------------------------------------------------------------ contrast helpers
export function parseColor(input: string): [number, number, number, number] | undefined {
  const s = input.trim().toLowerCase();
  const named: Record<string, string> = { white: '#ffffff', black: '#000000' };
  const v = named[s] ?? s;
  let m = /^#([0-9a-f]{3})$/.exec(v);
  if (m) return [...m[1]].map((c) => parseInt(c + c, 16)).concat(1) as [number, number, number, number];
  m = /^#([0-9a-f]{6})$/.exec(v);
  if (m) return [0, 2, 4].map((i) => parseInt(m![1].slice(i, i + 2), 16)).concat(1) as [number, number, number, number];
  m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)$/.exec(v);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
  return undefined;
}

function luminance([r, g, b]: number[]): number {
  const lin = [r, g, b].map((c) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

export function contrastRatio(fg: number[], bg: number[]): number {
  const [a, b] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}

function inlineBackground(el: Element | null): string | undefined {
  for (let cur = el; cur; cur = cur.parentElement) {
    const style = (cur as HTMLElement).style;
    const bg = style?.backgroundColor || '';
    if (bg && bg !== 'transparent') return bg;
  }
  return undefined;
}

const VAGUE_LINK_TEXT = new Set(['click here', 'here', 'read more', 'more', 'link', 'this', 'learn more', 'click', 'this link']);

function builtinChecks(ctx: AuditContext, page: CrawledPage, includeAxeEquivalents: boolean): void {
  const doc = page.dom.window.document;
  const url = page.url;

  // Heading order: a heading may go at most one level deeper than the previous one.
  let prev = 0;
  for (const h of Array.from(doc.querySelectorAll('h1, h2, h3, h4, h5, h6'))) {
    const level = Number(h.tagName[1]);
    if (prev && level > prev + 1) {
      ctx.findings.add('a11y-heading-order', { url, detail: `h${prev} followed by h${level}: "${truncate(h.textContent ?? '', 60)}"` });
    }
    prev = level;
  }

  // Contrast, where both colours are computable from inline styles.
  for (const el of Array.from(doc.querySelectorAll('[style]'))) {
    const fgRaw = (el as HTMLElement).style.color;
    if (!fgRaw || !el.textContent?.trim()) continue;
    const fg = parseColor(fgRaw);
    const bg = parseColor(inlineBackground(el) ?? '#ffffff');
    if (!fg || !bg || fg[3] < 1 || bg[3] < 1) continue;
    const ratio = contrastRatio(fg, bg);
    if (ratio < THRESHOLDS.contrastMin) {
      ctx.findings.add('a11y-contrast', { url, detail: `Contrast ${ratio.toFixed(2)}:1 for "${truncate(el.textContent ?? '', 50)}"` });
    }
  }

  // Vague link text.
  for (const a of Array.from(doc.querySelectorAll('a[href]'))) {
    const text = (a.textContent ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (VAGUE_LINK_TEXT.has(text)) ctx.findings.add('a11y-link-text', { url, detail: `"${a.textContent?.trim()}" -> ${a.getAttribute('href')}` });
  }

  if (!includeAxeEquivalents) return;
  // Fallback rules used only when axe-core cannot run.
  for (const img of Array.from(doc.querySelectorAll('img:not([alt])'))) {
    ctx.findings.add('a11y-image-alt', { url, detail: truncate(img.outerHTML) });
  }
  if (!doc.documentElement.getAttribute('lang')) ctx.findings.add('a11y-html-lang', { url });
  if (!doc.title.trim()) ctx.findings.add('a11y-document-title', { url });
  for (const input of Array.from(doc.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]), select, textarea'))) {
    const id = input.getAttribute('id');
    const labelled =
      input.closest('label') ||
      (id && doc.querySelector(`label[for="${id}"]`)) ||
      input.getAttribute('aria-label') ||
      input.getAttribute('aria-labelledby') ||
      input.getAttribute('title');
    if (!labelled) ctx.findings.add('a11y-form-label', { url, detail: truncate(input.outerHTML) });
  }
  for (const a of Array.from(doc.querySelectorAll('a[href]'))) {
    const text = (a.textContent ?? '').trim();
    const imgAlt = Array.from(a.querySelectorAll('img[alt]')).some((i) => i.getAttribute('alt')?.trim());
    if (!text && !imgAlt && !a.getAttribute('aria-label')) ctx.findings.add('a11y-link-name', { url, detail: truncate(a.outerHTML) });
  }
}

export async function checkAccessibility(ctx: AuditContext): Promise<'axe-core+jsdom' | 'builtin'> {
  let engine: 'axe-core+jsdom' | 'builtin' = loadAxe() ? 'axe-core+jsdom' : 'builtin';
  for (const page of ctx.pages) {
    let axeOk = false;
    if (engine === 'axe-core+jsdom') {
      try {
        const violations = await runAxe(page);
        axeOk = true;
        for (const v of violations) {
          let ruleId = AXE_RULE_MAP[v.id];
          if (!ruleId) {
            ruleId = `a11y-axe-${v.id}`;
            ctx.findings.defineRule({
              id: ruleId,
              category: 'accessibility',
              severity: AXE_IMPACT_SEVERITY[v.impact ?? 'moderate'] ?? 'medium',
              title: v.help,
              why: `${v.description} Problems like this make the page harder or impossible to use for people with disabilities, and can be an accessibility-law risk.`,
              fix: `Ask your developer to fix the listed elements. Technical guidance: ${v.helpUrl}`,
              learnMore: v.helpUrl,
            });
          }
          for (const node of v.nodes) {
            ctx.findings.add(ruleId, { url: page.url, detail: truncate(node.html) });
          }
        }
      } catch {
        engine = 'builtin';
      }
    }
    builtinChecks(ctx, page, !axeOk);
  }
  return engine;
}
