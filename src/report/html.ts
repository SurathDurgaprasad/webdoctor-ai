/**
 * Self-contained HTML report: one file, inline CSS, no scripts, works offline.
 * The look (check-up sheet, prescription-ink accents, big score, pulse trace,
 * severity inks) follows the approved WebDoctor AI redesign; the content follows
 * this build's Report type. A severity filter works with CSS only (no script).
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

/** Colour band for a 0-100 score, shared by the verdict, the trace and the area bars. */
export function band(score: number): 'ok' | 'soon' | 'now' {
  if (score >= 90) return 'ok';
  if (score >= 50) return 'soon';
  return 'now';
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
  return `<svg class="pulse b-${band(score)}" viewBox="0 0 600 100" preserveAspectRatio="none" aria-hidden="true"><path d="M0 50 ${beats} L600 50"/></svg>`;
}

/** Filter groups for the no-script severity filter: [id, label, severities]. */
const FILTERS: [string, string, Severity[]][] = [
  ['now', 'Fix now', ['critical', 'high']],
  ['soon', 'Fix soon', ['medium']],
  ['polish', 'Polish', ['low', 'info']],
];

function filterBar(report: Report): string {
  const total = report.findings.length;
  if (total < 2) return '';
  const opts = FILTERS.map(([id, label, sevs]) => [id, label, report.findings.filter((f) => sevs.includes(f.severity)).length] as const)
    .filter(([, , n]) => n > 0)
    .map(([id, label, n]) => `<label for="f-${id}"><input type="radio" name="show" id="f-${id}" value="${id}">${label} ${n}</label>`)
    .join('');
  return `<fieldset class="filter"><legend>Show</legend><label for="f-all"><input type="radio" name="show" id="f-all" value="all" checked>All ${total}</label>${opts}</fieldset>`;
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
  <p class="where"><span>${f.affected.length === 1 ? '1 place' : `${f.affected.length} places`}</span><span>Rule <code>${esc(f.ruleId)}</code></span></p></header>
  <div class="cols">
    <div><h4>Why it matters</h4><p>${esc(f.why)}</p></div>
    <div><h4>How to fix it</h4><p>${esc(f.fix)}${f.learnMore ? ` <a href="${esc(f.learnMore)}">Learn more</a>` : ''}</p></div>
  </div>
  <details><summary>Where we found it, for your developer (${f.affected.length})</summary>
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
  const overall = report.scores.overall;
  const first = report.findings.filter((f) => f.severity === 'critical' || f.severity === 'high').slice(0, 5);
  const counts = (['critical', 'high', 'medium', 'low'] as Severity[])
    .map((sev) => `<li class="sev-${sev}"><b>${s[sev]}</b> ${SEVERITY_LABEL[sev].toLowerCase()}</li>`)
    .join('');
  const areas = CATEGORIES.map(
    (c) => `<li class="b-${band(report.scores[c])}"><span>${CATEGORY_LABEL[c]}</span><b data-area="${c}">${report.scores[c]}</b><span class="bar" style="--v:${report.scores[c]}%"></span></li>`,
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
<main class="body">
<section class="vitals" aria-label="Overall result">
  <div class="patient"><p class="for">Website health report for</p><h1>${esc(name)}</h1><p class="url">${esc(report.target)}</p></div>
  <div class="score b-${band(overall)}" data-score="${overall}"><span class="num">${overall}</span><span class="of">/100</span><p class="verdict">${verdict(overall)}</p></div>
  ${pulse(overall)}
</section>
<section class="dx"><h2>Diagnosis</h2><p>${esc(diagnosis(report))}</p>
  <ul class="counts">${counts}</ul>
  <ul class="areas" aria-label="Score for each area out of 100">${areas}</ul></section>
${first.length ? `<section class="plan"><h2><span class="rxm" aria-hidden="true">℞</span>Fix these first</h2><ol>${first.map((f) => `<li><a href="#${esc(f.id)}">${esc(f.title)}</a><span>${esc(f.fix)}</span></li>`).join('')}</ol></section>` : ''}
${filterBar(report)}
${sections}
<section class="pages"><h2>Pages checked</h2><div class="tbl"><table><thead><tr><th scope="col">Page</th><th scope="col">Status</th><th scope="col">Weight</th><th scope="col">Requests</th><th scope="col">Server time</th></tr></thead><tbody>
${pages}
</tbody></table></div>${skipped}</section>
<footer class="method"><h2>How this was checked</h2><p>Pages on ${esc(site)} that could be reached from the start page (up to ${report.options.maxPages}) were fetched, following robots.txt, and checked for broken links and images, speed, search basics, security headers and accessibility. Each problem appears once, with every place it was found. ${engine}</p>
<p class="small">Generated ${esc(report.finishedAt)} in ${(report.durationMs / 1000).toFixed(1)} s. This report shows what automated checks saw at that moment; a developer should confirm the fixes.</p></footer>
</main>
</div></body></html>`;
}

/**
 * Design tokens and base styles shared by the report and the web server's pages.
 * Clinical paper, prescription-ink blue, severity inks; light and dark (screen only).
 * No web fonts are loaded here (the report must work offline and under a strict CSP):
 * Atkinson Hyperlegible and Kalam are used when installed, otherwise system faces.
 */
export const TOKENS = `
:root{color-scheme:light dark;
--paper:light-dark(#F7F9FC,#11142A);--sheet:light-dark(#FFFFFF,#191D36);--wash:light-dark(#ECF0F7,#0C0F21);
--ink:light-dark(#141A2E,#ECEEF7);--ink2:light-dark(#4C5570,#AAB1C9);--line:light-dark(#D9DEEA,#2E3454);
--rx:light-dark(#3426C9,#ADA6FF);--rx-on:light-dark(#FFFFFF,#12152A);--rx-soft:light-dark(#ECEAFE,#272552);
--crit:light-dark(#8E1010,#FFB4A8);--on-crit:light-dark(#FFFFFF,#2A0A06);--now:light-dark(#B42318,#FF8A7A);--soon:light-dark(#8A5300,#F2B35B);
--polish:light-dark(#55607A,#AAB3C9);--ok:light-dark(#1B7340,#6FD39A);--grid:light-dark(rgba(196,40,60,.10),rgba(255,138,122,.08));
--sans:"Atkinson Hyperlegible Next","Atkinson Hyperlegible","Segoe UI Variable Text","Segoe UI",system-ui,-apple-system,"Helvetica Neue",sans-serif;
--hand:"Kalam","Segoe Print","Bradley Hand","Chalkboard SE",cursive}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--paper);color:var(--ink);font:16.5px/1.6 var(--sans);font-feature-settings:"tnum"}
a{color:var(--rx)}
:focus-visible{outline:3px solid var(--rx);outline-offset:3px;border-radius:4px}
h1,h2,h3{line-height:1.12;text-wrap:balance}
.brand{display:flex;align-items:center;gap:10px;font-weight:800;font-size:19px;color:var(--ink);text-decoration:none}
.rx{display:inline-grid;place-items:center;width:36px;height:36px;border-radius:50%;background:var(--rx);color:var(--rx-on);font:700 21px/1 var(--hand)}
.tag{display:inline-flex;align-items:center;gap:6px;padding:2px 10px;border-radius:999px;font-size:14px;font-weight:700;white-space:nowrap;border:1.5px solid currentColor;color:var(--polish)}
.tag::before{content:"";width:8px;height:8px;border-radius:50%;background:currentColor}
.sev-critical .tag{background:var(--crit);border-color:var(--crit);color:var(--on-crit)}.sev-high .tag{color:var(--now)}.sev-medium .tag{color:var(--soon)}.sev-info .tag{border-style:dashed}
.b-ok{--band:var(--ok)}.b-soon{--band:var(--soon)}.b-now{--band:var(--now)}
.small{font-size:13.5px}
`;

export const CSS = TOKENS + `
.sheet{max-width:920px;margin:24px auto;background:var(--sheet);border:1px solid var(--line);border-radius:6px 6px 20px 20px;box-shadow:0 30px 70px -40px rgba(20,26,46,.45)}
.mast{display:flex;justify-content:space-between;align-items:center;gap:8px 20px;flex-wrap:wrap;padding:14px 44px;border-bottom:2px solid var(--ink);border-radius:6px 6px 0 0;
 background-image:linear-gradient(var(--grid) 1px,transparent 1px),linear-gradient(90deg,var(--grid) 1px,transparent 1px);background-size:11px 11px}
.meta{display:flex;gap:4px 18px;color:var(--ink2);font-size:14px;flex-wrap:wrap}
.body{display:block;padding:8px 44px 44px}
.vitals{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:8px 24px;padding:32px 0 0}
.for{margin:0;color:var(--ink2)}h1{font-size:40px;font-weight:800;margin:4px 0 6px;letter-spacing:-.015em}
.url{margin:0;color:var(--ink2);font-size:14px;word-break:break-all}
.score{text-align:right}.num{font-size:92px;font-weight:800;line-height:.9;letter-spacing:-.03em;color:var(--band)}.of{font-size:24px;color:var(--ink2)}
.verdict{margin:6px 0 0;font:700 22px/1.2 var(--hand);color:var(--band)}
.pulse{grid-column:1/-1;width:100%;height:64px;margin-top:6px}.pulse path{fill:none;stroke:var(--band);stroke-width:2.2;stroke-linejoin:round;stroke-dasharray:1400;stroke-dashoffset:1400;animation:trace 1.8s ease-out forwards}
@keyframes trace{to{stroke-dashoffset:0}}@media (prefers-reduced-motion:reduce){.pulse path{animation:none;stroke-dashoffset:0}}
h2{font-size:23px;font-weight:800;margin:40px 0 12px}h2 small{font-size:15px;color:var(--ink2);font-weight:600}h3{font-size:19px;margin:8px 0 2px}h4{font-size:14.5px;margin:0 0 2px;color:var(--ink2)}
.dx p{font-size:18px;max-width:66ch;margin:0}
.counts{list-style:none;padding:0;margin:16px 0 0;display:flex;gap:10px 28px;flex-wrap:wrap}.counts b{font-size:28px;margin-right:4px}
.counts .sev-critical b{color:var(--crit)}.counts .sev-high b{color:var(--now)}.counts .sev-medium b{color:var(--soon)}.counts .sev-low b{color:var(--polish)}
.areas{list-style:none;padding:0;margin:24px 0 0;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px 36px}
.areas li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 12px;align-items:baseline}.areas b{font-size:20px}
.bar{grid-column:1/-1;height:6px;border-radius:3px;background:linear-gradient(90deg,var(--band) var(--v),var(--line) var(--v))}
.plan h2{display:flex;align-items:baseline;gap:10px}.rxm{font:700 34px/1 var(--hand);color:var(--rx)}
.plan ol{list-style:none;counter-reset:rx;margin:0;padding:0;border:1.5px solid var(--rx);border-radius:14px;overflow:hidden}
.plan li{counter-increment:rx;display:grid;grid-template-columns:44px minmax(0,1fr);gap:2px 12px;padding:14px 16px;border-top:1px solid var(--line)}.plan li:first-child{border-top:0}
.plan li::before{content:counter(rx);grid-row:1/span 2;display:grid;place-items:center;width:36px;height:36px;border-radius:50%;background:var(--rx);color:var(--rx-on);font:700 20px/1 var(--hand)}
.plan a{font-weight:700;color:var(--ink);text-decoration-color:var(--rx);text-underline-offset:3px}.plan span{color:var(--ink2);font-size:15.5px}
.filter{border:0;margin:40px 0 0;padding:14px;border-radius:14px;background:var(--wash);display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.filter legend{float:left;font-weight:700;margin-right:6px;font-size:15px}
.filter label{position:relative;display:inline-flex;align-items:center;min-height:44px;padding:0 14px;border-radius:999px;border:1.5px solid var(--line);background:var(--sheet);cursor:pointer;font-size:15px;font-weight:600}
.filter input{position:absolute;opacity:0;inset:0;margin:0;cursor:pointer}
.filter label:has(input:checked){background:var(--ink);color:var(--paper);border-color:var(--ink)}
.filter label:has(input:focus-visible){outline:3px solid var(--rx);outline-offset:2px}
.body:has(#f-now:checked) .issue:not(.sev-critical,.sev-high),.body:has(#f-now:checked) .cat:not(:has(.sev-critical,.sev-high)),
.body:has(#f-soon:checked) .issue:not(.sev-medium),.body:has(#f-soon:checked) .cat:not(:has(.sev-medium)),
.body:has(#f-polish:checked) .issue:not(.sev-low,.sev-info),.body:has(#f-polish:checked) .cat:not(:has(.sev-low,.sev-info)){display:none}
.cat:has(.issue:target),.issue:target{display:block!important}
.cat h2{border-top:1px solid var(--line);padding-top:24px;margin-top:32px}
.issue{border-left:4px solid var(--polish);padding:2px 0 2px 18px;margin:0 0 28px;break-inside:avoid-page;scroll-margin-top:24px}
.sev-critical.issue{border-color:var(--crit)}.sev-high.issue{border-color:var(--now)}.sev-medium.issue{border-color:var(--soon)}.sev-info.issue{border-color:var(--line)}
.where{margin:0;color:var(--ink2);font-size:14.5px;display:flex;flex-wrap:wrap;gap:2px 16px}
.cols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px;margin:12px 0 4px}.cols p{margin:0}
details{margin-top:6px}summary{cursor:pointer;color:var(--rx);font-weight:700;font-size:15px;min-height:44px;display:flex;align-items:center}
.ev{padding-left:18px;font-size:14.5px;word-break:break-all;margin:4px 0}.ev li{margin-bottom:6px}.ev small{display:block;color:var(--ink2)}.u{font-weight:700}
code{background:var(--wash);padding:1px 6px;border-radius:4px;font-size:13px;color:var(--ink)}
.tbl{overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:15px}th,td{text-align:left;padding:10px 8px;border-bottom:1px solid var(--line);vertical-align:top}
thead th{font-size:14px;color:var(--ink2);font-weight:700;border-bottom:2px solid var(--ink)}td small{display:block;color:var(--ink2)}
.method p{max-width:70ch;color:var(--ink2)}.note{background:var(--wash);padding:10px 14px;border-radius:10px;font-size:15px}
@media (max-width:640px){.sheet{margin:0;border-radius:0;border-width:0 0 1px}.mast,.body{padding-inline:18px}.vitals{grid-template-columns:minmax(0,1fr)}.score{text-align:left}.num{font-size:68px}h1{font-size:30px}.cols,.areas{grid-template-columns:minmax(0,1fr)}}
@media print{:root{color-scheme:light}body{background:#fff}.sheet{margin:0;max-width:none;border:0;box-shadow:none}.mast,.body{padding-inline:0}
 .vitals{grid-template-columns:minmax(0,1fr) auto}.score{text-align:right}.cols,.areas{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
 .pulse path{animation:none;stroke-dashoffset:0}.filter{display:none}.issue,.cat{display:block!important}summary{color:var(--ink)}}
`;
