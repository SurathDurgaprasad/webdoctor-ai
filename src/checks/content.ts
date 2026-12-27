import nspell from 'nspell';
import dictionary from 'dictionary-en';
import type { Finding } from '../types.ts';

const speller = nspell(dictionary as unknown as { aff: Buffer; dic: Buffer });
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE', 'KBD', 'SAMP', 'TEMPLATE', 'SVG']);
// Latin filler and common Indian-English words that the en-US dictionary does not know.
const IGNORE = new Set(('lorem ipsum dolor sit amet consectetur adipiscing elit sed eiusmod tempor incididunt labore dolore magna aliqua ' +
  'lakh lakhs crore crores rupee rupees ghee paneer biryani dosa idli vada samosa chaat katli kaju barfi halwa ladoo laddu jalebi rasgulla ' +
  'masala tikka naan roti chapati paratha pulao dal dhal chai lassi kurta saree sari mehndi haldi sangeet puja pooja diwali holi pongal ugadi ' +
  'ayurvedic ayurveda gst upi paytm kirana tiffin dabba mithai namkeen').split(' '));
const PLACEHOLDER = /\b(lorem ipsum|dolor sit amet|todo:|tbd|insert (text|image) here|your text here|coming soon!!)/i;

export function visibleText(doc: Document): string {
  const out: string[] = [];
  const walk = (n: Node) => {
    if (n.nodeType === 1) {
      const el = n as Element;
      if (SKIP_TAGS.has(el.tagName.toUpperCase()) || el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return;
    } else if (n.nodeType === 3) out.push(n.textContent ?? '');
    n.childNodes.forEach(walk);
  };
  if (doc.body) walk(doc.body);
  return out.join(' ').replace(/\s+/g, ' ').trim();
}

/** Candidate words: lowercase alphabetic words of 3+ letters. Capitalised words are usually names, so they are skipped. */
export function candidateWords(text: string): string[] {
  return (text.match(/(?<![\w@./-])[a-z][a-z']{2,}(?![\w@/-])/g) ?? []).map((w) => w.replace(/'s$/, ''));
}

/**
 * Site-level spelling and placeholder check. Words that are unknown to the
 * dictionary but appear on 3+ pages are treated as brand/domain vocabulary.
 */
export function contentCheck(pages: { url: string; doc: Document }[]): Finding[] {
  const findings: Finding[] = [];
  const pageWords = pages.map((p) => ({ url: p.url, text: visibleText(p.doc) }));
  const pageFreq = new Map<string, number>();
  for (const p of pageWords) for (const w of new Set(candidateWords(p.text))) pageFreq.set(w, (pageFreq.get(w) ?? 0) + 1);

  for (const p of pageWords) {
    const bad = new Map<string, string[]>();
    for (const w of new Set(candidateWords(p.text))) {
      if (IGNORE.has(w) || speller.correct(w) || (pageFreq.get(w) ?? 0) >= 3) continue;
      bad.set(w, speller.suggest(w).slice(0, 2));
    }
    if (bad.size) {
      const list = [...bad].slice(0, 12).map(([w, s]) => (s.length ? `${w} → ${s.join(' / ')}` : w));
      findings.push({
        rule: 'spelling',
        category: 'content',
        severity: bad.size >= 5 ? 'medium' : 'low',
        pageUrl: p.url,
        detail: `${bad.size} likely spelling mistake(s)`,
        evidence: list.join('\n'),
      });
    }
    const ph = PLACEHOLDER.exec(p.text);
    if (ph) {
      const i = Math.max(0, ph.index - 40);
      findings.push({ rule: 'placeholder-text', category: 'content', severity: 'medium', pageUrl: p.url, detail: `Placeholder text "${ph[0]}" is visible to customers`, evidence: '…' + p.text.slice(i, ph.index + 80) + '…' });
    }
  }
  return findings;
}
