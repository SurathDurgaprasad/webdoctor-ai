/*
 * WebDoctor front end: the sample check-up sheet, a live check against a
 * WebDoctor server (see config.js), the fix plan, and the visitor's own
 * Claude key. Works as a static page on GitHub Pages.
 */
import { MODELS, checkKeyFormat, createKeyStore, friendlyApiError, templatePlan, writeAiPlan } from './plan.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const safeStore = (name) => {
  try {
    return window[name];
  } catch {
    return null;
  }
};
const keys = createKeyStore(safeStore('sessionStorage'), safeStore('localStorage'));
const apiBase = String(window.WEBDOCTOR_CONFIG?.apiBase ?? '').trim().replace(/\/+$/, '');
const api = (p) => `${apiBase}${p}`;

/* ---------- sample check-up sheet (findings from fixtures/broken-site) ---------- */
{
  const label = { high: 'Fix now', medium: 'Fix soon', low: 'Polish' };
  const rows = [
    ['high', 'Broken links (page not found or server error)', 'home'],
    ['high', 'Pages not set up for phones (no viewport tag)', '4 pages'],
    ['high', 'Pages without a title', 'about'],
    ['high', 'Pages hidden from search engines (noindex)', 'about'],
    ['medium', 'Images without a text description (alt text)', 'home'],
    ['medium', 'Images that are too large', 'home'],
    ['low', 'Missing social sharing (Open Graph) tags', '4 pages'],
  ];
  const row = (r, wait) =>
    `<li><span class="vn">${esc(r[1])}</span><span class="vd">${wait ? 'Reading the pages…' : 'Found on ' + esc(r[2])}</span><span class="tag ${wait ? 'wait' : r[0]}">${wait ? 'Checking' : label[r[0]]}</span></li>`;
  const vl = $('vitals');
  vl.innerHTML = rows.map((r) => row(r)).join('');
  const sheet = $('sheet');
  const msg = $('sample-msg');
  let timers = [];
  $('run-sample').addEventListener('click', () => {
    timers.forEach(clearTimeout);
    timers = [];
    sheet.classList.remove('play');
    void sheet.offsetWidth;
    sheet.classList.add('play');
    vl.innerHTML = rows.map((r) => row(r, 1)).join('');
    msg.textContent = 'Running the sample check-up on the test plumbing site…';
    const gap = reduce ? 0 : 360;
    rows.forEach((r, i) => timers.push(setTimeout(() => { vl.children[i].outerHTML = row(r); }, 600 + gap * i)));
    timers.push(setTimeout(() => { msg.innerHTML = 'Check-up done: 4 of these problems need fixing now. <a href="#report">Read the full sample report</a>'; }, reduce ? 50 : 700 + gap * rows.length));
    if (innerWidth < 940) sheet.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  });

  const checks = [
    ['Links', 'Every link is followed: pages not found, server errors, links that never finish loading and servers that cannot be reached.', 'link-*'],
    ['Images', 'Missing alt text, files over 300 KB, missing width and height, and images that fail to load.', 'image-*'],
    ['Speed', 'Server response time, page weight, number of requests, render-blocking scripts, compression and caching headers.', 'speed-*'],
    ['Search (SEO)', 'Titles, descriptions, headings, canonical links, language, phone viewport, noindex, sitemap and social sharing tags.', 'seo-*'],
    ['Security', 'HTTPS, HSTS, Content-Security-Policy, clickjacking protection, mixed content and cookie flags.', 'security-*'],
    ['Accessibility', 'axe-core WCAG 2.0/2.1 A and AA rules plus heading order, colour contrast and vague link text.', 'a11y-*'],
  ];
  $('checklist').innerHTML = checks.map((c) => `<tr><td data-l="Area">${esc(c[0])}</td><td data-l="What it looks at">${esc(c[1])}</td><td data-l="Rule ids" class="rules"><code>${esc(c[2])}</code></td></tr>`).join('');
  const steps = [
    ['Enter your address', 'Paste your home page. Only sites you own or manage.'],
    ['We read your public pages', 'Up to 10 pages on the same site, following its robots.txt. Forms are never submitted.'],
    ['Get your report and fix plan', 'Each problem in plain words, what it costs you and how to fix it, plus a PDF. Add your Claude key for a plan written by Claude.'],
  ];
  $('steps').innerHTML = steps.map((s) => `<li><h3>${esc(s[0])}</h3><p>${esc(s[1])}</p></li>`).join('');
}

/* ---------- the visitor's Claude key ---------- */
const dialog = $('key-dialog');
const keyInput = $('key-input');
const keyErr = $('key-err');
const remember = $('key-remember');
const modelSelect = $('key-model');
let opener = null;

modelSelect.innerHTML = MODELS.map((m) => `<option value="${esc(m.id)}">${esc(m.label)}</option>`).join('');

function showKeyError(text) {
  keyErr.textContent = text;
  keyErr.hidden = !text;
  if (text) keyInput.setAttribute('aria-invalid', 'true');
  else keyInput.removeAttribute('aria-invalid');
}

function renderKeyStatus() {
  const has = Boolean(keys.get());
  for (const el of document.querySelectorAll('[data-key-status]')) {
    el.textContent = has ? 'Using your key' : 'Template mode';
    el.classList.toggle('on', has);
  }
  $('key-state').textContent = has
    ? `Using your key${keys.remembered() ? ', remembered on this device' : ' until you close this tab'}.`
    : 'No key saved. The fix plan uses template mode.';
  $('key-remove').hidden = !has;
  renderPlanActions();
}

function openKeyDialog(ev) {
  opener = ev?.currentTarget ?? document.activeElement;
  keyInput.value = '';
  showKeyError('');
  remember.checked = keys.remembered();
  modelSelect.value = keys.model();
  $('key-saved').textContent = '';
  dialog.showModal();
  keyInput.focus();
}
for (const b of document.querySelectorAll('[data-open-key]')) b.addEventListener('click', openKeyDialog);
$('key-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => {
  keyInput.value = '';
  if (opener && document.contains(opener)) opener.focus();
});
keyInput.addEventListener('input', () => { if (!keyErr.hidden && !checkKeyFormat(keyInput.value)) showKeyError(''); });
modelSelect.addEventListener('change', () => keys.setModel(modelSelect.value));

$('key-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  if (!keyInput.value.trim() && keys.get()) {
    // No new key typed: keep the saved one, with the remember choice as ticked now.
    keys.save(keys.get(), remember.checked);
    keys.setModel(modelSelect.value);
    renderKeyStatus();
    $('key-saved').textContent = remember.checked ? 'Key kept, remembered on this device.' : 'Key kept until you close this tab.';
    return;
  }
  const problem = checkKeyFormat(keyInput.value);
  if (problem) {
    showKeyError(problem);
    keyInput.focus();
    return;
  }
  try {
    keys.save(keyInput.value, remember.checked);
  } catch {
    showKeyError('This browser blocked saving the key. Allow site storage for this page, then try again.');
    return;
  }
  keys.setModel(modelSelect.value);
  keyInput.value = '';
  showKeyError('');
  renderKeyStatus();
  $('key-saved').textContent = remember.checked ? 'Key saved on this device.' : 'Key saved until you close this tab.';
});

$('key-remove').addEventListener('click', () => {
  keys.remove();
  renderKeyStatus();
  $('key-saved').textContent = 'Key removed from this browser.';
  keyInput.focus();
});

/* ---------- fix plan ---------- */
let current = null; // { report, name }
let planBusy = false;

function renderPlan(plan) {
  const out = $('plan-out');
  const mode = plan.mode === 'ai' ? `Written by Claude (${esc(plan.model || 'your model')}) with your key` : 'Template mode: add your Claude key for AI-written results';
  const tag = (u) => (u === 'Fix now' ? 'high' : u === 'Fix soon' ? 'medium' : 'low');
  out.innerHTML = `<p class="plan-mode">${mode}</p><p class="plan-sum">${esc(plan.summary)}</p>
${plan.steps.length ? `<ol class="rx-steps">${plan.steps.map((s) => `<li><div class="rx-head"><h4>${esc(s.title)}</h4><span class="tag ${tag(s.urgency)}">${esc(s.urgency)}</span></div><p><b>Why it matters:</b> ${esc(s.why)}</p><p><b>How to fix it:</b> ${esc(s.how)}</p><p class="where">Where: ${esc(s.where)}</p></li>`).join('')}</ol>` : ''}
${plan.more ? `<p class="fine">${plan.more} more smaller fix${plan.more === 1 ? ' is' : 'es are'} listed in the full report.</p>` : ''}`;
}

function renderPlanActions() {
  const box = $('plan-actions');
  if (!current) {
    box.innerHTML = '';
    return;
  }
  box.innerHTML = keys.get()
    ? `<button class="btn" type="button" id="plan-ai">Write the plan with Claude</button>`
    : `<button class="btn" type="button" data-open-key>Add your Claude key</button><span class="fine">Template mode works without one.</span>`;
  box.querySelector('[data-open-key]')?.addEventListener('click', openKeyDialog);
  box.querySelector('#plan-ai')?.addEventListener('click', aiPlan);
}

function setReport(report, name) {
  current = { report, name };
  $('plan-for').textContent = name;
  $('plan-msg').textContent = '';
  renderPlan(templatePlan(report));
  renderPlanActions();
}

async function aiPlan() {
  if (!current || planBusy) return;
  const apiKey = keys.get();
  if (!apiKey) return renderPlanActions();
  planBusy = true;
  const btn = $('plan-ai');
  const sheet = $('plan-sheet');
  btn.disabled = true;
  btn.textContent = 'Claude is writing your plan…';
  sheet.classList.add('busy');
  $('plan-msg').className = 'msg';
  $('plan-msg').textContent = 'Claude is reading the report. This usually takes under a minute.';
  try {
    const plan = await writeAiPlan(current.report, { apiKey, model: keys.model() });
    renderPlan(plan);
    $('plan-msg').textContent = 'Your fix plan is ready.';
  } catch (err) {
    $('plan-msg').className = 'msg err';
    $('plan-msg').textContent = `${friendlyApiError(err)} The template plan below is unchanged.`;
  } finally {
    planBusy = false;
    sheet.classList.remove('busy');
    renderPlanActions();
    if ($('plan-ai')) {
      $('plan-ai').textContent = 'Write the plan with Claude again';
      $('plan-ai').focus();
    }
  }
}

async function loadSample() {
  try {
    const res = await fetch('sample-report.json');
    if (!res.ok) throw new Error();
    setReport(await res.json(), 'Sunny Side Plumbing (sample test site)');
  } catch {
    $('plan-for').textContent = 'No report yet';
    $('plan-out').innerHTML = '<p class="plan-sum">Run a check, and its fix plan appears here.</p>';
  }
}

/* ---------- live check against a WebDoctor server ---------- */
const form = $('check-form');
const urlInput = $('check-url');
const urlErr = $('check-err');
const checkBtn = $('check-btn');
const status = $('check-status');
let polling = 0;

function urlProblem(value) {
  const v = value.trim();
  if (!v) return 'Enter your website address, for example https://www.yourbusiness.in';
  try {
    const u = new URL(v);
    if (u.protocol === 'http:' || u.protocol === 'https:') return '';
  } catch {
    /* fall through */
  }
  return 'Enter the full address, starting with https://, for example https://www.yourbusiness.in';
}

function showUrlError(text) {
  urlErr.textContent = text;
  urlErr.hidden = !text;
  if (text) urlInput.setAttribute('aria-invalid', 'true');
  else urlInput.removeAttribute('aria-invalid');
}

urlInput.addEventListener('blur', () => { if (urlInput.value.trim()) showUrlError(urlProblem(urlInput.value)); });
urlInput.addEventListener('input', () => { if (!urlErr.hidden && !urlProblem(urlInput.value)) showUrlError(''); });

function setStatus(html, kind = '') {
  status.className = `check-status ${kind}`;
  status.innerHTML = html;
}

async function getJson(path, init) {
  const res = await fetch(api(path), { ...init, headers: { accept: 'application/json', ...(init?.headers ?? {}) } });
  let body = {};
  try {
    body = await res.json();
  } catch {
    /* not JSON */
  }
  return { res, body };
}

function finish(job) {
  checkBtn.disabled = false;
  checkBtn.textContent = 'Check my website';
  if (job.state === 'failed') {
    setStatus(`<p class="err" role="alert">${esc(job.error || 'The check could not finish. Check the address and try again.')}</p>`, 'failed');
    return;
  }
  const f = job.files;
  setStatus(
    `<p class="score-line">Overall score <b>${esc(job.score)}/100</b></p>
<p class="links"><a class="btn small" href="${esc(api(f.html))}" target="_blank" rel="noopener">View report</a><a class="btn ghost small" href="${esc(api(f.pdf))}" target="_blank" rel="noopener">Download PDF</a><a class="btn ghost small" href="${esc(api(f.json))}" target="_blank" rel="noopener">JSON</a></p>
<p class="fine">Your fix plan is on the right. Reports are kept only while the server runs.</p>`,
    'done',
  );
  getJson(f.json)
    .then(({ res, body }) => { if (res.ok) setReport(body, job.url); })
    .catch(() => {});
}

async function poll(id, token) {
  for (;;) {
    if (token !== polling) return;
    let job;
    try {
      const { res, body } = await getJson(`/api/jobs/${encodeURIComponent(id)}`);
      if (!res.ok) throw new Error(body.error || 'Report not found.');
      job = body;
    } catch (err) {
      checkBtn.disabled = false;
      checkBtn.textContent = 'Check my website';
      setStatus(`<p class="err" role="alert">${esc(err.message || 'Lost contact with the server.')} Try the check again.</p>`, 'failed');
      return;
    }
    if (job.state === 'done' || job.state === 'failed') return finish(job);
    setStatus(`<p>${job.state === 'queued' ? 'In the queue, waiting for a free checker…' : `Checking ${esc(job.url)}: loading pages and running checks. This usually takes under a minute.`}</p>`, 'busy');
    await new Promise((r) => setTimeout(r, 2500));
  }
}

form.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const problem = urlProblem(urlInput.value);
  if (problem) {
    showUrlError(problem);
    urlInput.focus();
    return;
  }
  showUrlError('');
  checkBtn.disabled = true;
  checkBtn.textContent = 'Starting the check…';
  setStatus('<p>Sending your address to the checker…</p>', 'busy');
  try {
    const { res, body } = await getJson('/api/audit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: urlInput.value.trim() }) });
    if (!res.ok) {
      checkBtn.disabled = false;
      checkBtn.textContent = 'Check my website';
      if (res.status === 400) {
        setStatus('');
        showUrlError(body.error || urlProblem(urlInput.value) || 'Check the address and try again.');
        urlInput.focus();
      } else setStatus(`<p class="err" role="alert">${esc(body.error || 'The server could not start the check. Try again.')}</p>`, 'failed');
      return;
    }
    poll(body.id, ++polling);
  } catch {
    checkBtn.disabled = false;
    checkBtn.textContent = 'Check my website';
    setStatus('<p class="err" role="alert">Could not reach the WebDoctor server. Check your connection and try again.</p>', 'failed');
  }
});

async function detectServer() {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch(api('/api/health'), { signal: ctl.signal, headers: { accept: 'application/json' } });
    const body = res.ok ? await res.json() : null;
    return body?.service === 'webdoctor' ? body : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function start() {
  renderKeyStatus();
  await loadSample();
  $('server-state').textContent = apiBase ? 'Connecting to the WebDoctor server… a sleeping free server can take a little while to wake up.' : 'Looking for a WebDoctor server…';
  const health = await detectServer();
  if (!health) {
    $('server-state').innerHTML = apiBase
      ? 'The WebDoctor server did not answer. It may be asleep or restarting. <button class="linkish" type="button" id="retry-server">Try again</button>'
      : 'This copy of the page has no WebDoctor server connected, so live checks are off. The sample report and its fix plan below still work. <a href="#free">Run your own server</a> to check any site.';
    $('retry-server')?.addEventListener('click', start);
    form.hidden = true;
    return;
  }
  $('server-state').textContent = `Connected. A check reads up to ${health.maxPages} public pages on your site.`;
  form.hidden = false;
  const job = new URLSearchParams(location.search).get('job');
  if (job && /^[0-9a-f-]{36}$/.test(job)) {
    checkBtn.disabled = true;
    checkBtn.textContent = 'Loading your report…';
    poll(job, ++polling);
  }
}

start();
