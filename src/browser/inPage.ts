// Functions evaluated inside the audited page with page.evaluate(). They must
// be self-contained: no imports or closures over module scope.

export interface Box { x: number; y: number; width: number; height: number }

export function findOverlaps(): { selector: string; label: string; coveredBy: string; box: Box }[] {
  const sel = (el: Element): string => {
    if (el.id) return `#${el.id}`;
    const cls = (el.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((c) => `.${c}`).join('');
    return el.tagName.toLowerCase() + cls;
  };
  const out: { selector: string; label: string; coveredBy: string; box: Box }[] = [];
  const els = Array.from(document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, [role=button]'));
  for (const el of els) {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (r.width < 4 || r.height < 4 || cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue;
    el.scrollIntoView({ block: 'center' });
    const rr = el.getBoundingClientRect();
    const points = [
      [rr.left + rr.width / 2, rr.top + rr.height / 2],
      [rr.left + 3, rr.top + 3],
      [rr.right - 3, rr.bottom - 3],
    ];
    let coveredHits = 0;
    let coverer: Element | null = null;
    for (const [x, y] of points) {
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
      const top = document.elementFromPoint(x, y);
      if (top && top !== el && !el.contains(top) && !top.contains(el)) {
        coveredHits++;
        coverer = top;
      }
    }
    // Centre covered, or two corners covered: a real overlap rather than a rounded edge.
    if (coverer && coveredHits >= 2) {
      out.push({ selector: sel(el), label: (el.textContent || el.getAttribute('aria-label') || el.getAttribute('placeholder') || sel(el)).trim().slice(0, 60), coveredBy: sel(coverer), box: { x: rr.left + scrollX, y: rr.top + scrollY, width: rr.width, height: rr.height } });
    }
  }
  window.scrollTo(0, 0);
  return out;
}

export function findOverflow(): { scrollWidth: number; viewport: number; selector: string; box: Box } | null {
  const vw = document.documentElement.clientWidth;
  const sw = document.documentElement.scrollWidth;
  if (sw <= vw + 1) return null;
  let worst: Element | null = null;
  let worstRight = vw;
  for (const el of Array.from(document.body.querySelectorAll('*'))) {
    const r = el.getBoundingClientRect();
    if (r.right > worstRight + 1 && r.width > 0) {
      // Prefer the outermost element that overflows by the most.
      if (!worst || r.right > worstRight || !worst.contains(el)) {
        if (!worst || r.right > worstRight) { worst = el; worstRight = r.right; }
      }
    }
  }
  if (!worst) return null;
  const r = worst.getBoundingClientRect();
  const name = worst.id ? `#${worst.id}` : worst.tagName.toLowerCase() + ((worst.getAttribute('class') || '').trim() ? '.' + (worst.getAttribute('class') || '').trim().split(/\s+/)[0] : '');
  return { scrollWidth: sw, viewport: vw, selector: name, box: { x: r.left + scrollX, y: r.top + scrollY, width: Math.min(r.width, vw), height: Math.min(r.height, 400) } };
}

export function findSmallTargets(): string[] {
  const out: string[] = [];
  for (const el of Array.from(document.querySelectorAll('a[href], button, input:not([type=hidden]), select, [role=button]'))) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && (r.width < 24 || r.height < 24) && getComputedStyle(el).display !== 'inline') {
      out.push(`${el.tagName.toLowerCase()} "${(el.textContent || '').trim().slice(0, 30)}" ${Math.round(r.width)}×${Math.round(r.height)}px`);
    }
  }
  return out;
}
