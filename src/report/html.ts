import { diagnosis, groupIssues, verdict, type Issue } from './group.ts';
import type { AuditResult, Severity } from '../types.ts';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const SEV_LABEL: Record<Severity, string> = { critical: 'Critical', high: 'Fix now', medium: 'Fix soon', low: 'Polish' };
const CATEGORY_LABEL: Record<string, string> = { links: 'Links', images: 'Images', mobile: 'Phones', performance: 'Speed', accessibility: 'Accessibility', content: 'Content', seo: 'Search and trust', stability: 'Broken features', layout: 'Layout' };

function path(u: string): string {
  try { const x = new URL(u); return x.pathname + x.search; } catch { return u; }
}

/** ECG-style trace whose spikes shrink as health improves; the one decorative element of the report. */
function pulse(score: number): string {
  const amp = 8 + (100 - score) * 0.32;
  const beats = [0, 1, 2, 3].map((i) => {
    const x = 40 + i * 140;
    return `L${x} 50 L${x + 12} 50 L${x + 20} ${50 - amp} L${x + 30} ${50 + amp * 0.7} L${x + 38} 50`;
  }).join(' ');
  return `<svg class="pulse" viewBox="0 0 600 100" preserveAspectRatio="none" aria-hidden="true"><path d="M0 50 ${beats} L600 50"/></svg>`;
}

function issueCard(i: Issue, n: number): string {
  const ev = i.findings.filter((f) => f.evidence || f.detail).slice(0, 6);
  const shots = i.findings.filter((f) => f.screenshot).slice(0, 2);
  const repro = i.findings.find((f) => f.reproduce)?.reproduce;
  return `<article class="issue sev-${i.severity}" id="issue-${n}">
  <header><span class="tag">${SEV_LABEL[i.severity]}</span><h3>${esc(i.title)}</h3>
  <p class="where">${i.pages.length === 1 ? `On ${esc(path(i.pages[0]))}` : `On ${i.pages.length} pages: ${i.pages.slice(0, 4).map((p) => esc(path(p))).join(', ')}${i.pages.length > 4 ? '…' : ''}`}</p></header>
  <div class="cols">
    <div><h4>What it costs you</h4><p>${esc(i.impact)}</p></div>
    <div><h4>How to fix it</h4><p>${esc(i.fix)}</p></div>
  </div>
  ${shots.map((f) => `<figure><img src="${esc(f.screenshot)}" alt="Screenshot of the problem on ${esc(path(f.pageUrl))}" loading="lazy"><figcaption>${esc(f.detail)}</figcaption></figure>`).join('')}
  <details><summary>Technical details for your developer (${i.findings.length})</summary>
    <ul class="ev">${ev.map((f) => `<li><span class="pg">${esc(path(f.pageUrl))}</span> ${esc(f.detail)}${f.evidence ? `<pre>${esc(f.evidence)}</pre>` : ''}</li>`).join('')}</ul>
    ${repro ? `<h4>Steps to see it</h4><ol>${repro.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
  </details>
</article>`;
}

export function renderHtml(result: AuditResult, meta: { business?: string } = {}): string {
  const issues = groupIssues(result);
  const counts = (['critical', 'high', 'medium', 'low'] as Severity[]).map((s) => [s, issues.filter((i) => i.severity === s).length] as const);
  const site = new URL(result.target).host;
  const date = new Date(result.finishedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  const first = issues.filter((i) => i.severity === 'critical' || i.severity === 'high').slice(0, 5);
  const byCat = new Map<string, Issue[]>();
  issues.forEach((i) => byCat.set(i.category, [...(byCat.get(i.category) ?? []), i]));
  let n = 0;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Website health report: ${esc(meta.business ?? site)}</title>
<style>${CSS}</style></head>
<body><div class="sheet">
<header class="mast">
  <div class="brand"><span class="rx" aria-hidden="true">℞</span> WebDoctor AI</div>
  <div class="meta"><span>${esc(date)}</span><span>${result.pages.length} pages checked</span><span>${result.engine === 'browser' ? 'Full browser check' : 'Quick check'}</span></div>
</header>
<section class="vitals" aria-label="Overall result">
  <div class="patient"><p class="for">Website health report for</p><h1>${esc(meta.business ?? site)}</h1><p class="url">${esc(result.target)}</p></div>
  <div class="score"><span class="num">${result.score}</span><span class="of">/100</span><p class="verdict">${verdict(result.score)}</p></div>
  ${pulse(result.score)}
</section>
<section class="dx"><h2>Diagnosis</h2><p>${esc(diagnosis(result, issues))}</p>
  <ul class="counts">${counts.map(([s, c]) => `<li class="sev-${s}"><b>${c}</b> ${SEV_LABEL[s].toLowerCase()}</li>`).join('')}</ul></section>
${first.length ? `<section class="plan"><h2>Fix these first</h2><ol>${first.map((i) => `<li><a href="#issue-${issues.indexOf(i) + 1}">${esc(i.title)}</a><span>${esc(i.fix)}</span></li>`).join('')}</ol></section>` : ''}
${[...byCat].map(([cat, list]) => `<section class="cat"><h2>${esc(CATEGORY_LABEL[cat] ?? cat)}</h2>${list.map((i) => issueCard(i, ++n)).join('')}</section>`).join('')}
<section class="pages"><h2>Pages checked</h2><table><thead><tr><th>Page</th><th>Status</th><th>Size</th><th>Server time</th></tr></thead><tbody>
${result.pages.map((p) => `<tr><td>${esc(path(p.url))}<small>${esc(p.title)}</small></td><td>${p.status || 'failed'}</td><td>${(p.bytes / 1024).toFixed(1)} KB</td><td>${Math.round(p.loadMs)} ms</td></tr>`).join('')}
</tbody></table>
${result.pages.some((p) => p.screenshots.length) ? `<div class="thumbs">${result.pages.flatMap((p) => p.screenshots.map((s) => `<figure><img src="${esc(s.path)}" alt="${esc(s.label)} view of ${esc(path(p.url))}" loading="lazy"><figcaption>${esc(path(p.url))}, ${esc(s.label)}</figcaption></figure>`)).join('')}</div>` : ''}
</section>
<footer class="method"><h2>How this was checked</h2><p>Every page on ${esc(site)} that we could reach from the home page (up to the page limit) was loaded and checked for broken links and images, phone readiness, speed, security, search basics, spelling and accessibility (axe-core). Findings are grouped so each problem appears once with every page it affects.</p>
${result.notes.map((x) => `<p class="note">${esc(x)}</p>`).join('')}
<p class="small">Generated ${esc(result.finishedAt)} by WebDoctor AI. This report describes what our automated checks saw at that moment; a developer should confirm fixes.</p></footer>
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
.vitals{display:grid;grid-template-columns:1fr auto;align-items:end;gap:8px 24px;padding:36px 0 0;position:relative}
.for{margin:0;color:var(--ink2)}h1{font-size:40px;line-height:1.1;margin:4px 0 6px;letter-spacing:-.01em}
.url{margin:0;color:var(--ink2);font-size:14px;word-break:break-all}
.score{text-align:right}.num{font-size:88px;font-weight:700;line-height:.9;letter-spacing:-.03em}.of{font-size:24px;color:var(--ink2)}
.verdict{margin:6px 0 0;font-weight:600;color:var(--high)}
.pulse{grid-column:1/-1;width:100%;height:70px;margin-top:10px}.pulse path{fill:none;stroke:var(--trace);stroke-width:2.2;stroke-linejoin:round;stroke-dasharray:1400;stroke-dashoffset:1400;animation:trace 1.8s ease-out forwards}
@keyframes trace{to{stroke-dashoffset:0}}@media (prefers-reduced-motion:reduce){.pulse path{animation:none;stroke-dashoffset:0}}
h2{font-size:22px;margin:40px 0 12px}h3{font-size:19px;margin:6px 0 2px}h4{font-size:14px;margin:0 0 4px;color:var(--ink2)}
.dx p{font-size:18px;max-width:68ch;margin:0}
.counts{list-style:none;padding:0;margin:18px 0 0;display:flex;gap:28px;flex-wrap:wrap}.counts b{font-size:26px;margin-right:4px}
.counts .sev-critical b{color:var(--crit)}.counts .sev-high b{color:var(--high)}.counts .sev-medium b{color:var(--med)}.counts .sev-low b{color:var(--low)}
.plan ol{margin:0;padding-left:22px}.plan li{margin:0 0 10px}.plan a{color:var(--ink);font-weight:600}.plan span{display:block;color:var(--ink2);font-size:15px}
.cat h2{border-top:1px solid var(--line);padding-top:24px}
.issue{border-left:4px solid var(--low);padding:4px 0 4px 18px;margin:0 0 28px}
.sev-critical.issue{border-color:var(--crit)}.sev-high.issue{border-color:var(--high)}.sev-medium.issue{border-color:var(--med)}
.tag{font-size:13px;font-weight:700;color:var(--low)}.sev-critical .tag{color:var(--crit)}.sev-high .tag{color:var(--high)}.sev-medium .tag{color:var(--med)}
.where{margin:0;color:var(--ink2);font-size:14px;word-break:break-all}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin:12px 0}.cols p{margin:0}
figure{margin:12px 0}figure img{max-width:100%;border:1px solid var(--line);border-radius:4px}figcaption{font-size:13px;color:var(--ink2)}
details{margin-top:6px}summary{cursor:pointer;color:var(--green);font-weight:600;font-size:14px}
summary:focus-visible,a:focus-visible{outline:3px solid var(--green);outline-offset:2px}
.ev{padding-left:18px;font-size:14px}.pg{font-weight:600}
pre{background:var(--wash);padding:8px 10px;border-radius:4px;white-space:pre-wrap;word-break:break-all;font-size:12.5px;margin:6px 0}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:8px 6px;border-bottom:1px solid var(--line);vertical-align:top}td small{display:block;color:var(--ink2)}
.thumbs{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:14px;margin-top:16px}.thumbs img{max-height:260px;object-fit:cover;object-position:top;width:100%}
.method p{max-width:72ch;color:var(--ink2)}.note{background:var(--wash);padding:10px 12px;border-radius:4px}.small{font-size:13px}
@media (max-width:640px){.sheet{padding:20px 18px}.vitals{grid-template-columns:1fr}.score{text-align:left}.num{font-size:64px}h1{font-size:30px}.cols{grid-template-columns:1fr}}
@media print{body{background:#fff}.sheet{padding:0;max-width:none}details{display:block}details>*{display:block}.pulse path{animation:none;stroke-dashoffset:0}}
`;
