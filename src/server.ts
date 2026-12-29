/**
 * Web front end (ported from the WebDoctor AI cloud build): a form that queues
 * an audit, a status page that refreshes itself, and the finished HTML, PDF
 * and JSON reports, plus a small JSON API (/api/*) with CORS for the static
 * front end in site/ (GitHub Pages), which the server also serves at /app/.
 * No framework. Put it behind a reverse proxy with TLS in production
 * (Hugging Face Spaces does this for you).
 *
 * The server never sees a Claude API key: the optional AI fix plan is written
 * in the visitor's browser with the visitor's own key (see site/plan.js).
 *
 *   npm run serve            # development, runs src/server.ts with tsx
 *   npm run build && npm start   # production, runs dist/server.js
 */
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { TOKENS, band, escapeHtml as esc, renderHtml, verdict } from './report/html.js';
import { toJson } from './report/json.js';
import { assertSafeTarget, UnsafeTargetError } from './safety.js';
import type { AuditOptions, Report } from './types.js';

export type AuditRunner = (url: string, options: AuditOptions) => Promise<Report>;
export type PdfWriter = (report: Report, html: string, outPath: string) => Promise<unknown>;

export interface ServerConfig {
  /** Folder where each job's reports are written. */
  dataDir: string;
  maxPages: number;
  /** Audits run at the same time; the rest wait in a queue. */
  concurrency: number;
  /** Audits one client IP may start per hour. */
  ratePerHour: number;
  /** Allow private/loopback targets. Only for auditing your own local fixture. */
  allowPrivate: boolean;
  /** If set, only these hostnames may be audited. */
  allowedHosts?: string[];
  timeoutMs: number;
  /** Finished jobs kept (oldest removed, with their files, beyond this). */
  maxJobs: number;
  /** Trust the first X-Forwarded-For address (set when behind Hugging Face Spaces or another proxy). */
  trustProxy: boolean;
  /** Extra origins allowed to call /api/* (GitHub Pages and localhost are always allowed). */
  corsOrigins: string[];
  /** Folder with the static front end, served at /app/. Unset: /app/ is not served. */
  siteDir?: string;
  /** Injected in tests; defaults to the real audit, PDF writer and DNS lookup. */
  runAudit?: AuditRunner;
  writePdf?: PdfWriter;
  resolve?: (host: string) => Promise<string[]>;
}

export function configFromEnv(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
  return {
    dataDir: path.resolve(env.WEBDOCTOR_DATA ?? 'data/jobs'),
    maxPages: num(env.WEBDOCTOR_MAX_PAGES, 10),
    concurrency: num(env.WEBDOCTOR_CONCURRENCY, 2),
    ratePerHour: num(env.WEBDOCTOR_RATE_PER_HOUR, 5),
    allowPrivate: env.WEBDOCTOR_ALLOW_PRIVATE === '1',
    allowedHosts: env.WEBDOCTOR_ALLOWED_HOSTS?.split(',').map((h) => h.trim()).filter(Boolean),
    timeoutMs: num(env.WEBDOCTOR_TIMEOUT_MS, 10000),
    maxJobs: num(env.WEBDOCTOR_MAX_JOBS, 200),
    trustProxy: env.WEBDOCTOR_TRUST_PROXY !== '0',
    corsOrigins: (env.WEBDOCTOR_CORS_ORIGINS ?? '').split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean),
    siteDir: env.WEBDOCTOR_SITE_DIR ? path.resolve(env.WEBDOCTOR_SITE_DIR) : fs.existsSync(path.resolve('site/index.html')) ? path.resolve('site') : undefined,
  };
}

/** The GitHub Pages origin of the public front end. */
export const PAGES_ORIGIN = 'https://surathdurgaprasad.github.io';

/** Origins that may call the JSON API from a browser: GitHub Pages, localhost and any extra ones configured. */
export function isAllowedOrigin(origin: string | undefined, extra: string[] = []): boolean {
  if (!origin) return false;
  if (origin === PAGES_ORIGIN || extra.includes(origin)) return true;
  return /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/.test(origin);
}

/** Files of the static front end that /app/ serves; nothing else in the folder is reachable. */
const SITE_FILES: Record<string, string> = {
  'index.html': 'text/html; charset=utf-8',
  'config.js': 'text/javascript; charset=utf-8',
  'app.js': 'text/javascript; charset=utf-8',
  'plan.js': 'text/javascript; charset=utf-8',
  'report.html': 'text/html; charset=utf-8',
  'sample-report.json': 'application/json; charset=utf-8',
};

/** CSP for /app/: fonts from Google, the Claude SDK from esm.sh, AI calls straight to api.anthropic.com. */
const APP_CSP =
  "default-src 'self'; script-src 'self' https://esm.sh; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
  "font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' https://esm.sh https://api.anthropic.com; frame-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'";

type JobState = 'queued' | 'running' | 'done' | 'failed';
export interface Job {
  id: string;
  url: string;
  state: JobState;
  error?: string;
  score?: number;
  createdAt: number;
}

const FILE_TYPES: Record<string, string> = {
  'report.html': 'text/html; charset=utf-8',
  'report.pdf': 'application/pdf',
  'report.json': 'application/json; charset=utf-8',
};

/** Styles for the server's own pages (form, status, result); tokens come from the report. */
const APP_CSS = `
body{font-size:17px;overflow-x:clip}
.wrap{max-width:1180px;margin:0 auto;padding:0 clamp(16px,4vw,40px)}
.top{display:flex;align-items:center;padding:16px 0}
.rx{width:40px;height:40px;font-size:24px}
main{display:block;padding:20px 0 64px}
h1{font-size:clamp(32px,4.8vw,56px);font-weight:800;letter-spacing:-.02em;line-height:1.05;margin:0}
p{margin:0}
.hero{display:grid;grid-template-columns:minmax(0,6fr) minmax(0,5fr);gap:clamp(28px,4.5vw,72px);align-items:center}
.lede{font-size:19px;color:var(--ink2);max-width:44ch;margin:20px 0 28px}
.form label{display:block;font-weight:700;margin-bottom:4px}
.help{font-size:15px;color:var(--ink2);margin-bottom:10px;max-width:52ch}
.row{display:flex;flex-wrap:wrap;gap:10px}
.row input{flex:1 1 260px;min-height:54px;padding:0 16px;font:inherit;font-size:18px;color:var(--ink);background:var(--sheet);border:2px solid var(--line);border-radius:12px}
.row input:focus-visible{outline:none;border-color:var(--rx);box-shadow:0 0 0 4px var(--rx-soft)}
.row input[aria-invalid=true]{border-color:var(--now)}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:54px;padding:0 24px;font:inherit;font-weight:700;font-size:18px;border-radius:12px;border:2px solid var(--rx);background:var(--rx);color:var(--rx-on);cursor:pointer;text-decoration:none}
.btn:hover{background:color-mix(in oklab,var(--rx) 86%,var(--ink))}
.btn.ghost{background:transparent;color:var(--rx)}.btn.ghost:hover{background:var(--rx-soft)}
.err{margin-top:12px;color:var(--now);font-weight:700;max-width:52ch}
.fine{margin-top:22px;font-size:15px;color:var(--ink2);max-width:52ch}
.card{background:var(--sheet);border:1px solid var(--line);border-radius:6px 6px 18px 18px;box-shadow:0 30px 60px -30px rgba(20,26,46,.35),0 2px 0 var(--line);margin:0}
.hero .card{rotate:.6deg}
.card-head{display:flex;justify-content:space-between;align-items:center;gap:8px 16px;flex-wrap:wrap;padding:12px 20px;border-bottom:1px solid var(--line);font-size:14px;color:var(--ink2);border-radius:6px 6px 0 0;
 background-image:linear-gradient(var(--grid) 1px,transparent 1px),linear-gradient(90deg,var(--grid) 1px,transparent 1px);background-size:11px 11px}
.card-head b{color:var(--ink);font-size:15px}
.ecg{flex:1 1 120px;height:28px;max-width:220px}.ecg path{fill:none;stroke:var(--now);stroke-width:2.2;stroke-linejoin:round}
.card-body{padding:18px 20px 22px}
.hero .card-body>p:first-child{font:700 19px/1.25 var(--hand);color:var(--rx)}
.reads{list-style:none;margin:10px 0 0;padding:0}
.reads li{display:grid;gap:2px;padding:10px 0;border-top:1px solid var(--line)}
.reads b{font-weight:700}.reads span{font-size:14.5px;color:var(--ink2);line-height:1.45}
.status{max-width:760px}
.status h1{font-size:clamp(28px,4vw,44px);word-break:break-word;margin-bottom:12px}
.status .card{margin-top:28px}
.status .card-body p+p{margin-top:8px}
.score-line{font-size:18px;color:var(--ink2);margin-top:14px}
.score-line b{display:block;font-size:clamp(64px,10vw,96px);font-weight:800;line-height:1;letter-spacing:-.03em;color:var(--band)}
.verdict{font:700 24px/1.2 var(--hand);color:var(--band);margin-top:4px}
.links{display:flex;flex-wrap:wrap;gap:10px;margin-top:26px}
.again{margin-top:22px}
.foot{padding:28px 0 48px;border-top:1px solid var(--line);color:var(--ink2);font-size:14.5px}
@media (max-width:900px){.hero{grid-template-columns:minmax(0,1fr)}.hero .card{rotate:0deg}}
@media (prefers-reduced-motion:no-preference){.busy .ecg path{stroke-dasharray:24 220;animation:beat 1.6s linear infinite}@keyframes beat{to{stroke-dashoffset:-244}}}
`;

const FONTS =
  '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>' +
  '<link href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Next:wght@400..800&family=Kalam:wght@700&display=swap" rel="stylesheet">';

const ECG =
  '<svg class="ecg" viewBox="0 0 220 40" preserveAspectRatio="none" aria-hidden="true"><path d="M0 20 H38 L44 20 L49 7 L55 31 L60 20 H110 L116 20 L121 7 L127 31 L132 20 H182 L188 20 L193 7 L199 31 L204 20 H220"/></svg>';

function page(title: string, body: string, refresh = false): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${refresh ? '<meta http-equiv="refresh" content="3">' : ''}<title>${esc(title)}</title>${FONTS}<style>${TOKENS}${APP_CSS}</style></head>
<body><div class="wrap"><header class="top"><a class="brand" href="/"><span class="rx" aria-hidden="true">℞</span>WebDoctor AI</a></header>
<main id="main">${body}</main>
<footer class="foot">Only check websites you own or manage. We read public pages only, follow robots.txt and never submit forms.</footer></div></body></html>`;
}

/** What the check-up reads, shown beside the form. */
const READS: [string, string][] = [
  ['Links', 'Pages not found, server errors and links that never finish loading.'],
  ['Images', 'Missing descriptions, files over 300 KB and pictures that fail to load.'],
  ['Speed', 'Server time, page weight, blocking scripts, compression and caching.'],
  ['Search (SEO)', 'Titles, descriptions, headings, phone viewport, sitemap and sharing tags.'],
  ['Security', 'HTTPS, security headers, mixed content and cookie settings.'],
  ['Accessibility', 'WCAG rules with axe-core, heading order, contrast and vague link text.'],
];

function homePage(error = '', value = '', app = false): string {
  return page(
    'WebDoctor AI: free website check',
    `<section class="hero" aria-labelledby="hero-title">
<div>
<h1 id="hero-title">Check your website for problems that cost you customers</h1>
<p class="lede">Enter your web address. WebDoctor reads your pages like a doctor reads vital signs, then explains each problem in plain language: why it matters and how to fix it, with a PDF to hand to your developer.</p>
<form class="form" method="post" action="/audit">
<label for="u">Your website address</label>
<p class="help" id="u-help">Start with https://, for example https://www.yourbusiness.in</p>
<div class="row"><input id="u" type="url" name="url" required autocomplete="url" spellcheck="false" placeholder="https://www.yourbusiness.in" value="${esc(value)}" aria-describedby="u-help${error ? ' u-err' : ''}"${error ? ' aria-invalid="true"' : ''}><button class="btn" type="submit">Check my website</button></div>
${error ? `<p class="err" id="u-err" role="alert">${esc(error)}</p>` : ''}
</form>
<p class="fine">A check reads up to 10 public pages and usually takes under a minute. Free and open source.</p>
${app ? '<p class="fine"><a href="/app/">Open the full app</a> for a fix plan written by Claude with your own API key.</p>' : ''}
</div>
<figure class="card" aria-labelledby="reads-title">
<div class="card-head"><b id="reads-title">Check-up sheet</b>${ECG}<span>Six areas, each scored 0 to 100</span></div>
<div class="card-body"><p>What we read on every page</p><ul class="reads">${READS.map(([h, d]) => `<li><b>${esc(h)}</b><span>${esc(d)}</span></li>`).join('')}</ul></div>
</figure>
</section>`,
  );
}

function statusPage(job: Job, app = false): string {
  const head = (label: string) => `<div class="card-head"><b>${label}</b>${ECG}</div>`;
  if (job.state === 'done') {
    const score = job.score ?? 0;
    return page(
      'Report ready',
      `<section class="status" aria-labelledby="t"><h1 id="t">Your report for ${esc(job.url)} is ready</h1>
<div class="card b-${band(score)}">${head('Check-up done')}<div class="card-body">
<p class="score-line">Overall score: <b>${job.score}/100</b></p><p class="verdict">${verdict(score)}</p>
<p class="links"><a class="btn" href="/jobs/${job.id}/report.html">View report</a><a class="btn ghost" href="/jobs/${job.id}/report.pdf">Download PDF</a><a class="btn ghost" href="/jobs/${job.id}/report.json">JSON</a></p>
</div></div>
<p class="again"><a href="/">Check another site</a>${app ? ` or <a href="/app/?job=${job.id}">get a fix plan for this report</a>` : ''}</p></section>`,
    );
  }
  if (job.state === 'failed') {
    return page(
      'Check failed',
      `<section class="status" aria-labelledby="t"><h1 id="t">The check could not finish</h1>
<div class="card b-now">${head('Check-up stopped')}<div class="card-body"><p class="err">${esc(job.error ?? '')}</p></div></div>
<p class="again"><a class="btn" href="/">Try another address</a></p></section>`,
    );
  }
  return page(
    'Checking…',
    `<section class="status" aria-labelledby="t"><h1 id="t">Checking ${esc(job.url)}</h1>
<div class="card busy">${head(job.state === 'queued' ? 'In the queue' : 'Check-up in progress')}<div class="card-body">
<p role="status">${job.state === 'queued' ? 'Waiting for a free checker…' : 'Loading pages and running checks. This usually takes under a minute.'}</p>
<p class="help">This page updates by itself every few seconds. Your report appears here when it is ready.</p>
</div></div></section>`,
    true,
  );
}

function notFound(message: string, link: string): string {
  return page('Not found', `<section class="status" aria-labelledby="t"><h1 id="t">${message}</h1><p class="again">${link}</p></section>`);
}

function send(res: ServerResponse, status: number, body: string, headers: Record<string, string> = {}): void {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY',
    ...headers,
  });
  res.end(body);
}

async function readBody(req: IncomingMessage, limit = 4096): Promise<string> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > limit) throw new Error('Body too large');
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export interface WebServer {
  server: http.Server;
  jobs: Map<string, Job>;
  /** Resolves when no audit is running or queued (used by tests). */
  idle(): Promise<void>;
}

export function createWebServer(cfg: ServerConfig): WebServer {
  const jobs = new Map<string, Job>();
  const queue: Job[] = [];
  const hits = new Map<string, number[]>();
  let running = 0;
  let idleWaiters: (() => void)[] = [];

  const runAudit: AuditRunner = cfg.runAudit ?? (async (url, options) => (await import('./audit.js')).runAudit(url, options));
  const writePdf: PdfWriter = cfg.writePdf ?? (async (report, html, out) => (await import('./report/pdf.js')).writePdf(report, html, out));

  const rateLimited = (ip: string): boolean => {
    const now = Date.now();
    const list = (hits.get(ip) ?? []).filter((t) => now - t < 3_600_000);
    if (list.length >= cfg.ratePerHour) {
      hits.set(ip, list);
      return true;
    }
    list.push(now);
    hits.set(ip, list);
    return false;
  };

  const prune = () => {
    const finished = [...jobs.values()].filter((j) => j.state === 'done' || j.state === 'failed').sort((a, b) => a.createdAt - b.createdAt);
    while (jobs.size > cfg.maxJobs && finished.length) {
      const old = finished.shift()!;
      jobs.delete(old.id);
      fs.rmSync(path.join(cfg.dataDir, old.id), { recursive: true, force: true });
    }
  };

  const pump = () => {
    while (running < cfg.concurrency && queue.length) {
      const job = queue.shift()!;
      running++;
      job.state = 'running';
      const outDir = path.join(cfg.dataDir, job.id);
      (async () => {
        const report = await runAudit(job.url, {
          maxPages: cfg.maxPages,
          timeoutMs: cfg.timeoutMs,
          concurrency: 4,
          blockPrivate: !cfg.allowPrivate,
        });
        const html = renderHtml(report);
        fs.mkdirSync(outDir, { recursive: true });
        fs.writeFileSync(path.join(outDir, 'report.json'), toJson(report));
        fs.writeFileSync(path.join(outDir, 'report.html'), html);
        await writePdf(report, html, path.join(outDir, 'report.pdf'));
        job.state = 'done';
        job.score = report.scores.overall;
      })()
        .catch((err: unknown) => {
          job.state = 'failed';
          job.error = 'The check could not finish. Check the address and try again.';
          console.error(`job ${job.id} failed:`, err instanceof Error ? err.message : err);
        })
        .finally(() => {
          running--;
          prune();
          pump();
          if (running === 0 && queue.length === 0) {
            const w = idleWaiters;
            idleWaiters = [];
            w.forEach((f) => f());
          }
        });
    }
  };

  /** Checks the address and the client's hourly limit, then queues an audit. */
  const startJob = async (target: string, req: IncomingMessage): Promise<{ job: Job } | { status: number; message: string }> => {
    try {
      await assertSafeTarget(target, { allowPrivate: cfg.allowPrivate, allowedHosts: cfg.allowedHosts, resolve: cfg.resolve });
    } catch (err) {
      return { status: 400, message: err instanceof UnsafeTargetError ? err.message : 'Enter a full address starting with https://' };
    }
    const forwarded = cfg.trustProxy ? (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0].trim() : undefined;
    const ip = forwarded || req.socket.remoteAddress || 'unknown';
    if (rateLimited(ip)) return { status: 429, message: 'You have run several checks in the last hour. Please try again later.' };
    const job: Job = { id: randomUUID(), url: new URL(target).href, state: 'queued', createdAt: Date.now() };
    jobs.set(job.id, job);
    queue.push(job);
    pump();
    return { job };
  };

  /** CORS headers for a browser call from an allowed origin (none otherwise). */
  const cors = (req: IncomingMessage): Record<string, string> => {
    const origin = req.headers.origin;
    if (!isAllowedOrigin(origin, cfg.corsOrigins)) return { vary: 'Origin' };
    return { 'access-control-allow-origin': origin!, vary: 'Origin' };
  };

  const sendJson = (req: IncomingMessage, res: ServerResponse, status: number, body: unknown): void => {
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'cache-control': 'no-store',
      ...cors(req),
    });
    res.end(JSON.stringify(body));
  };

  const jobJson = (job: Job) => ({
    id: job.id,
    url: job.url,
    state: job.state,
    ...(job.score !== undefined ? { score: job.score } : {}),
    ...(job.error ? { error: job.error } : {}),
    statusPage: `/jobs/${job.id}`,
    ...(job.state === 'done'
      ? { files: { html: `/jobs/${job.id}/report.html`, pdf: `/jobs/${job.id}/report.pdf`, json: `/jobs/${job.id}/report.json` } }
      : {}),
  });

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/') return send(res, 200, homePage('', '', Boolean(cfg.siteDir)));
      if (req.method === 'GET' && url.pathname === '/healthz') return send(res, 200, 'ok', { 'content-type': 'text/plain; charset=utf-8' });

      if (req.method === 'POST' && url.pathname === '/audit') {
        let target: string;
        try {
          target = (new URLSearchParams(await readBody(req)).get('url') ?? '').trim();
        } catch {
          return send(res, 413, homePage('That request was too large.'));
        }
        const started = await startJob(target, req);
        if (!('job' in started)) return send(res, started.status, homePage(started.message, target));
        res.writeHead(303, { location: `/jobs/${started.job.id}` }).end();
        return;
      }

      // JSON API for the static front end (site/), with CORS for GitHub Pages and localhost.
      if (url.pathname.startsWith('/api/')) {
        if (req.method === 'OPTIONS') {
          const allowed = cors(req);
          res.writeHead(204, {
            ...allowed,
            ...(allowed['access-control-allow-origin']
              ? {
                  'access-control-allow-methods': 'GET, POST, OPTIONS',
                  'access-control-allow-headers': 'content-type, x-anthropic-key',
                  'access-control-max-age': '600',
                }
              : {}),
          });
          return void res.end();
        }
        if (req.method === 'GET' && url.pathname === '/api/health') {
          return sendJson(req, res, 200, { ok: true, service: 'webdoctor', maxPages: cfg.maxPages, ratePerHour: cfg.ratePerHour });
        }
        if (req.method === 'POST' && url.pathname === '/api/audit') {
          let target: string;
          try {
            const body = JSON.parse(await readBody(req)) as { url?: unknown };
            target = typeof body.url === 'string' ? body.url.trim() : '';
          } catch (err) {
            const tooBig = err instanceof Error && err.message === 'Body too large';
            return sendJson(req, res, tooBig ? 413 : 400, { error: tooBig ? 'That request was too large.' : 'Send JSON like {"url": "https://www.example.com"}.' });
          }
          const started = await startJob(target, req);
          if (!('job' in started)) return sendJson(req, res, started.status, { error: started.message });
          return sendJson(req, res, 202, jobJson(started.job));
        }
        const am = /^\/api\/jobs\/([0-9a-f-]{36})$/.exec(url.pathname);
        if (req.method === 'GET' && am) {
          const job = jobs.get(am[1]);
          if (!job) return sendJson(req, res, 404, { error: 'Report not found. Reports are kept only while the server runs.' });
          return sendJson(req, res, 200, jobJson(job));
        }
        return sendJson(req, res, 404, { error: 'Unknown API address.' });
      }

      // The static front end, for a server that has the site/ folder (the Docker image does).
      if (req.method === 'GET' && cfg.siteDir && (url.pathname === '/app' || url.pathname.startsWith('/app/'))) {
        if (url.pathname === '/app') {
          res.writeHead(301, { location: '/app/' }).end();
          return;
        }
        const name = url.pathname.slice('/app/'.length) || 'index.html';
        const type = SITE_FILES[name];
        const body = type ? await fs.promises.readFile(path.join(cfg.siteDir, name)).catch(() => null) : null;
        if (!type || !body) return send(res, 404, notFound('Page not found', '<a href="/app/">Open the WebDoctor app</a>'));
        res.writeHead(200, {
          'content-type': type,
          'x-content-type-options': 'nosniff',
          'referrer-policy': 'no-referrer',
          'cache-control': 'no-cache',
          ...(type.startsWith('text/html') ? { 'content-security-policy': APP_CSP } : {}),
        });
        return void res.end(body);
      }

      const m = /^\/jobs\/([0-9a-f-]{36})(?:\/(report\.(?:html|pdf|json)))?$/.exec(url.pathname);
      if (req.method === 'GET' && m) {
        const job = jobs.get(m[1]);
        if (!job) return send(res, 404, notFound('Report not found', 'Reports are kept only while the server runs. <a href="/">Start a new check</a>'));
        const file = m[2];
        if (!file) return send(res, 200, statusPage(job, Boolean(cfg.siteDir)));
        if (job.state !== 'done') return send(res, 404, 'Not ready', { 'content-type': 'text/plain; charset=utf-8', ...cors(req) });
        const body = await fs.promises.readFile(path.join(cfg.dataDir, job.id, file)).catch(() => null);
        if (!body) return send(res, 404, 'Not found', { 'content-type': 'text/plain; charset=utf-8', ...cors(req) });
        res.writeHead(200, {
          'content-type': FILE_TYPES[file],
          'x-content-type-options': 'nosniff',
          'referrer-policy': 'no-referrer',
          'content-security-policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
          ...(file === 'report.pdf' ? { 'content-disposition': 'inline; filename="webdoctor-report.pdf"' } : {}),
          ...(file === 'report.json' ? cors(req) : {}),
        });
        return void res.end(body);
      }
      send(res, 404, notFound('Page not found', '<a href="/">Start a website check</a>'));
    } catch (err) {
      console.error('request failed:', err instanceof Error ? err.message : 'unknown error');
      if (!res.headersSent) send(res, 500, page('Error', '<section class="status"><h1>Something went wrong</h1><p class="again"><a href="/">Start a new check</a></p></section>'));
      else res.end();
    }
  });

  return {
    server,
    jobs,
    idle: () => (running === 0 && queue.length === 0 ? Promise.resolve() : new Promise<void>((r) => idleWaiters.push(r))),
  };
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const cfg = configFromEnv();
  // 7860 is the port Hugging Face Spaces expects; set PORT to use another.
  const port = Number(process.env.PORT ?? 7860);
  fs.mkdirSync(cfg.dataDir, { recursive: true });
  createWebServer(cfg).server.listen(port, () => {
    console.log(`WebDoctor AI on http://localhost:${port} (reports in ${cfg.dataDir}${cfg.allowPrivate ? ', private targets ALLOWED' : ''})`);
  });
}

