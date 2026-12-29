/**
 * Self-contained HTML report: one file, inline CSS, no scripts, works offline.
 * The look (masthead, big score, pulse trace, severity colours) comes from the
 * WebDoctor AI cloud build; the content follows this build's Report type.
 */
import { CATEGORIES, type Category, type Finding, type Report, type Severity } from '../types.js';

export const CATEGORY_LABEL: Record<Category, string> = {
  links: 'Links',
  images: 'Images',
  speed: 'Speed',
  seo: 'Search (SEO)',
  security: 'Security',
  accessibility: 'Accessibility',
};

export const SEVERITY_LABEL: Record<Severity, string> = {
  critical: 'Critical',
  high: 'Fix now',
  medium: 'Fix soon',
  low: 'Polish',
  info: 'For information',
};

/** Most affected URLs listed per finding; the rest are counted. */
const MAX_AFFECTED = 50;

/** Escapes text for element content and double-quoted attributes (every attribute here uses double quotes). */
export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}
const esc = escapeHtml;

function shortUrl(u: string, origin: string): string {
  try {
    const x = new URL(u);
    return x.origin === origin ? x.pathname + x.search : x.href;
  } catch {
    return u;
  }
}

export function verdict(score: number): string {
  if (score >= 90) return 'In good health';
  if (score >= 75) return 'Minor problems';
  if (score >= 50) return 'Needs attention';
  return 'Needs urgent attention';
}

/** One plain sentence: overall score, number of problems and the two weakest areas. */
export function diagnosis(report: Report): string {
  const { scores, summary } = report;
  if (summary.total === 0) return `No problems were found in the six areas checked on ${report.pages.length} page(s).`;
  const weakest = [...CATEGORIES].sort((a, b) => scores[a] - scores[b] || CATEGORIES.indexOf(a) - CATEGORIES.indexOf(b)).slice(0, 2);
  const urgent = summary.critical + summary.high;
  const urgentText = urgent ? `, ${urgent} of them urgent` : '';
  return (
    `We found ${summary.total} problem${summary.total === 1 ? '' : 's'}${urgentText}. ` +
    `The weakest areas are ${CATEGORY_LABEL[weakest[0]].toLowerCase()} (${scores[weakest[0]]}/100) and ${CATEGORY_LABEL[weakest[1]].toLowerCase()} (${scores[weakest[1]]}/100).`
  );
}

/** ECG-style trace whose spikes shrink as the score improves. Decorative only. */
function pulse(score: number): string {
  const amp = 8 + (100 - score) * 0.32;
  const beats = [0, 1, 2, 3]
    .map((i) => {
      const x = 40 + i * 140;
      return `L${x} 50 L${x + 12} 50 L${x + 20} ${(50 - amp).toFixed(1)} L${x + 30} ${(50 + amp * 0.7).toFixed(1)} L${x + 38} 50`;
    })
    .join(' ');
  return `<svg class="pulse" viewBox="0 0 600 100" preserveAspectRatio="none" aria-hidden="true"><path d="M0 50 ${beats} L600 50"/></svg>`;
}

function findingCard(f: Finding, origin: string): string {
  const shown = f.affected.slice(0, MAX_AFFECTED);
  const more = f.affected.length - shown.length;
  const items = shown
    .map((a) => {
      const on = a.foundOn?.length ? `<small>Found on ${a.foundOn.slice(0, 5).map((p) => esc(shortUrl(p, origin))).join(', ')}${a.foundOn.length > 5 ? ` and ${a.foundOn.length - 5} more` : ''}</small>` : '';
      return `<li><span class="u">${esc(shortUrl(a.url, origin))}</span>${a.detail ? ` <code>${esc(a.detail)}</code>` : ''}${on}</li>`;
    })
    .join('');
  return `<article class="issue sev-${f.severity}" id="${esc(f.id)}">
  <header><span class="tag">${SEVERITY_LABEL[f.severity]}</span><h3>${esc(f.title)}</h3>
  <p class="where">${f.affected.length === 1 ? '1 place' : `${f.affected.length} places`} · rule <code>${esc(f.ruleId)}</code></p></header>
  <div class="cols">
    <div><h4>Why it matters</h4><p>${esc(f.why)}</p></div>
    <div><h4>How to fix it</h4><p>${esc(f.fix)}${f.learnMore ? ` <a href="${esc(f.learnMore)}">Learn more</a>` : ''}</p></div>
  </div>
  <details><summary>Where we found it (${f.affected.length})</summary>
    <ul class="ev">${items}</ul>${more > 0 ? `<p class="small">and ${more} more (see report.json)</p>` : ''}
  </details>
</article>`;
}

export function renderHtml(report: Report, meta: { business?: string } = {}): string {
  const origin = (() => {
    try {
      return new URL(report.target).origin;
    } catch {
      return '';
    }
  })();
  const site = (() => {
    try {
      return new URL(report.target).host;
    } catch {
      return report.target;
    }
  })();
  const name = meta.business ?? site;
  const date = new Date(report.finishedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const s = report.summary;
  const first = report.findings.filter((f) => f.severity === 'critical' || f.severity === 'high').slice(0, 5);
  const counts = (['critical', 'high', 'medium', 'low'] as Severity[])
    .map((sev) => `<li class="sev-${sev}"><b>${s[sev]}</b> ${SEVERITY_LABEL[sev].toLowerCase()}</li>`)
    .join('');
  const areas = CATEGORIES.map(
    (c) => `<li><span>${CATEGORY_LABEL[c]}</span><b data-area="${c}">${report.scores[c]}</b><span class="bar" style="--v:${report.scores[c]}%"></span></li>`,
  ).join('');
  const sections = CATEGORIES.map((c) => {
    const list = report.findings.filter((f) => f.category === c);
    if (!list.length) return '';
    return `<section class="cat"><h2>${CATEGORY_LABEL[c]} <small>${report.scores[c]}/100</small></h2>${list.map((f) => findingCard(f, origin)).join('')}</section>`;
  }).join('');
  const pages = report.pages
    .map(
      (p) =>
        `<tr><td>${esc(shortUrl(p.url, origin))}${p.title ? `<small>${esc(p.title)}</small>` : ''}</td><td>${p.status || 'failed'}</td><td>${(p.totalBytes / 1024).toFixed(1)} KB</td><td>${p.requests}</td><td>${p.timeMs} ms</td></tr>`,
    )
    .join('');
  const skipped = report.skippedByRobots.length
    ? `<p class="note">Not checked because robots.txt asks crawlers to stay away: ${report.skippedByRobots.map((u) => esc(shortUrl(u, origin))).join(', ')}</p>`
    : '';
  const engine =
    report.accessibilityEngine === 'axe-core+jsdom'
      ? 'Accessibility was checked with axe-core (WCAG 2.0/2.1 A and AA rules) plus built-in checks.'
      : 'axe-core could not run, so accessibility was checked with built-in rules only.';

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Website health report: ${esc(name)}</title>
<style>${CSS}</style></head>
<body><div class="sheet">
<header class="mast">
  <div class="brand"><span class="rx" aria-hidden="true">℞</span> WebDoctor AI</div>
  <div class="meta"><span>${esc(date)}</span><span>${report.pages.length} page${report.pages.length === 1 ? '' : 's'} checked</span><span>webdoctor ${esc(report.tool.version)}</span></div>
</header>
<section class="vitals" aria-label="Overall result">
  <div class="patient"><p class="for">Website health report for</p><h1>${esc(name)}</h1><p class="url">${esc(report.target)}</p></div>
  <div class="score" data-score="${report.scores.overall}"><span class="num">${report.scores.overall}</span><span class="of">/100</span><p class="verdict">${verdict(report.scores.overall)}</p></div>
  ${pulse(report.scores.overall)}
</section>
<section class="dx"><h2>Diagnosis</h2><p>${esc(diagnosis(report))}</p>
  <ul class="counts">${counts}</ul>
  <ul class="areas">${areas}</ul></section>
${first.length ? `<section class="plan"><h2>Fix these first</h2><ol>${first.map((f) => `<li><a href="#${esc(f.id)}">${esc(f.title)}</a><span>${esc(f.fix)}</span></li>`).join('')}</ol></section>` : ''}
${sections}
<section class="pages"><h2>Pages checked</h2><table><thead><tr><th>Page</th><th>Status</th><th>Weight</th><th>Requests</th><th>Server time</th></tr></thead><tbody>
${pages}
</tbody></table>${skipped}</section>
<footer class="method"><h2>How this was checked</h2><p>Pages on ${esc(site)} that could be reached from the start page (up to ${report.options.maxPages}) were fetched, following robots.txt, and checked for broken links and images, speed, search basics, security headers and accessibility. Each problem appears once, with every place it was found. ${engine}</p>
<p class="small">Generated ${esc(report.finishedAt)} in ${(report.durationMs / 1000).toFixed(1)} s. This report shows what automated checks saw at that moment; a developer should confirm the fixes.</p></footer>
</div></body></html>`;
}

export const CSS = `
:root{--ink:#16233a;--ink2:#4a5872;--line:#d6dde8;--paper:#ffffff;--wash:#eef3f8;--green:#0f7b5f;--crit:#a3122f;--high:#c2410c;--med:#8a6100;--low:#53627a;--trace:#0f7b5f}
*{box-sizing:border-box}
body{margin:0;background:var(--wash);color:var(--ink);font:16px/1.55 "Segoe UI Variable Text","Segoe UI",system-ui,-apple-system,"Helvetica Neue",sans-serif;font-feature-settings:"tnum"}
.sheet{max-width:900px;margin:0 auto;background:var(--paper);padding:32px 44px 48px;min-height:100vh}
.mast{display:flex;justify-content:space-between;align-items:baseline;border-bottom:2px solid var(--ink);padding-bottom:10px;flex-wrap:wrap;gap:8px}
.brand{font-weight:700;font-size:18px;letter-spacing:.01em}.rx{color:var(--green);font-size:22px;margin-right:2px}
.meta{display:flex;gap:18px;color:var(--ink2);font-size:14px;flex-wrap:wrap}
.vitals{display:grid;grid-template-columns:1fr auto;align-items:end;gap:8px 24px;padding:36px 0 0}
.for{margin:0;color:var(--ink2)}h1{font-size:40px;line-height:1.1;margin:4px 0 6px;letter-spacing:-.01em}
.url{margin:0;color:var(--ink2);font-size:14px;word-break:break-all}
.score{text-align:right}.num{font-size:88px;font-weight:700;line-height:.9;letter-spacing:-.03em}.of{font-size:24px;color:var(--ink2)}
.verdict{margin:6px 0 0;font-weight:600;color:var(--high)}
.pulse{grid-column:1/-1;width:100%;height:70px;margin-top:10px}.pulse path{fill:none;stroke:var(--trace);stroke-width:2.2;stroke-linejoin:round;stroke-dasharray:1400;stroke-dashoffset:1400;animation:trace 1.8s ease-out forwards}
@keyframes trace{to{stroke-dashoffset:0}}@media (prefers-reduced-motion:reduce){.pulse path{animation:none;stroke-dashoffset:0}}
h2{font-size:22px;margin:40px 0 12px}h2 small{font-size:15px;color:var(--ink2);font-weight:600}h3{font-size:19px;margin:6px 0 2px}h4{font-size:14px;margin:0 0 4px;color:var(--ink2)}
.dx p{font-size:18px;max-width:68ch;margin:0}
.counts{list-style:none;padding:0;margin:18px 0 0;display:flex;gap:28px;flex-wrap:wrap}.counts b{font-size:26px;margin-right:4px}
.counts .sev-critical b{color:var(--crit)}.counts .sev-high b{color:var(--high)}.counts .sev-medium b{color:var(--med)}.counts .sev-low b{color:var(--low)}
.areas{list-style:none;padding:0;margin:22px 0 0;display:grid;grid-template-columns:1fr 1fr;gap:10px 32px}
.areas li{display:grid;grid-template-columns:1fr auto;gap:2px 12px;align-items:baseline}.areas b{font-size:20px}
.bar{grid-column:1/-1;height:6px;background:linear-gradient(90deg,var(--green) var(--v),var(--line) var(--v));border-radius:3px}
.plan ol{margin:0;padding-left:22px}.plan li{margin:0 0 10px}.plan a{color:var(--ink);font-weight:600}.plan span{display:block;color:var(--ink2);font-size:15px}
.cat h2{border-top:1px solid var(--line);padding-top:24px}
.issue{border-left:4px solid var(--low);padding:4px 0 4px 18px;margin:0 0 28px;break-inside:avoid-page}
.sev-critical.issue{border-color:var(--crit)}.sev-high.issue{border-color:var(--high)}.sev-medium.issue{border-color:var(--med)}.sev-info.issue{border-color:var(--line)}
.tag{font-size:13px;font-weight:700;color:var(--low)}.sev-critical .tag{color:var(--crit)}.sev-high .tag{color:var(--high)}.sev-medium .tag{color:var(--med)}
.where{margin:0;color:var(--ink2);font-size:14px}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin:12px 0}.cols p{margin:0}
details{margin-top:6px}summary{cursor:pointer;color:var(--green);font-weight:600;font-size:14px}
summary:focus-visible,a:focus-visible{outline:3px solid var(--green);outline-offset:2px}
.ev{padding-left:18px;font-size:14px;word-break:break-all}.ev small{display:block;color:var(--ink2)}.u{font-weight:600}
code{background:var(--wash);padding:1px 5px;border-radius:3px;font-size:12.5px}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:8px 6px;border-bottom:1px solid var(--line);vertical-align:top}td small{display:block;color:var(--ink2)}
.method p{max-width:72ch;color:var(--ink2)}.note{background:var(--wash);padding:10px 12px;border-radius:4px}.small{font-size:13px}
@media (max-width:640px){.sheet{padding:20px 18px}.vitals{grid-template-columns:1fr}.score{text-align:left}.num{font-size:64px}h1{font-size:30px}.cols,.areas{grid-template-columns:1fr}}
@media print{body{background:#fff}.sheet{padding:0;max-width:none;min-height:0}.vitals{grid-template-columns:1fr auto}.score{text-align:right}.cols,.areas{grid-template-columns:1fr 1fr}.pulse path{animation:none;stroke-dashoffset:0}summary{color:var(--ink)}}
`;
