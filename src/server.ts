// Minimal web front end: a form that queues an audit and shows the report.
// No framework, so it runs anywhere Node 22 runs. Put it behind a reverse
// proxy (TLS, request size limits) in production.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { runAudit } from './audit.ts';
import { renderHtml, CSS } from './report/html.ts';
import { renderPdf } from './report/pdf.ts';
import { assertSafeTarget, UnsafeTargetError } from './safety.ts';

const PORT = Number(process.env.PORT ?? 8080);
const DATA = resolve(process.env.WEBDOCTOR_DATA ?? 'data/jobs');
const ENGINE = process.env.WEBDOCTOR_ENGINE === 'browser' ? 'browser' : 'static';
const ALLOW_PRIVATE = process.env.WEBDOCTOR_ALLOW_PRIVATE === '1'; // only for local demos
const MAX_PAGES = Number(process.env.WEBDOCTOR_MAX_PAGES ?? 10);
const CONCURRENCY = Number(process.env.WEBDOCTOR_CONCURRENCY ?? 2);
const RATE_PER_HOUR = Number(process.env.WEBDOCTOR_RATE_PER_HOUR ?? 5);

type Job = { id: string; url: string; state: 'queued' | 'running' | 'done' | 'failed'; error?: string; score?: number };
const jobs = new Map<string, Job>();
const queue: Job[] = [];
let running = 0;
const hits = new Map<string, number[]>();

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const page = (title: string, body: string, refresh = false) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${refresh ? '<meta http-equiv="refresh" content="2">' : ''}<title>${esc(title)}</title><style>${CSS}
form{display:flex;gap:10px;flex-wrap:wrap;margin:18px 0}input[type=url]{flex:1 1 320px;font:inherit;padding:12px 14px;border:2px solid var(--ink);border-radius:6px}
button{font:inherit;font-weight:700;padding:12px 20px;border:0;border-radius:6px;background:var(--green);color:#fff;cursor:pointer}button:focus-visible,input:focus-visible{outline:3px solid var(--high);outline-offset:2px}
.err{color:var(--crit);font-weight:600}</style></head><body><div class="sheet"><header class="mast"><div class="brand"><span class="rx" aria-hidden="true">℞</span> WebDoctor AI</div></header>${body}</div></body></html>`;

function send(res: ServerResponse, status: number, html: string, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', ...headers });
  res.end(html);
}

function home(error = '', value = '') {
  return page('WebDoctor AI: free website check', `<h1 style="margin-top:32px">Check your website for problems that cost you customers</h1>
<p>Enter your web address. We check broken links and images, phone layout, speed, security, spelling and accessibility, then explain each problem in plain language with how to fix it.</p>
<form method="post" action="/audit"><label class="sr" for="u" style="position:absolute;left:-9999px">Website address</label>
<input id="u" type="url" name="url" required placeholder="https://www.yourbusiness.in" value="${esc(value)}"><button type="submit">Check my website</button></form>
${error ? `<p class="err" role="alert">${esc(error)}</p>` : ''}<p class="small">Only check sites you own or manage. We read public pages only and never submit forms.</p>`);
}

async function readBody(req: IncomingMessage): Promise<string> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 4096) throw new Error('Body too large');
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  if (list.length >= RATE_PER_HOUR) return true;
  list.push(now);
  hits.set(ip, list);
  return false;
}

function pump() {
  while (running < CONCURRENCY && queue.length) {
    const job = queue.shift()!;
    running++;
    job.state = 'running';
    const outDir = join(DATA, job.id);
    runAudit({ url: job.url, engine: ENGINE, outDir, maxPages: MAX_PAGES, allowPrivate: ALLOW_PRIVATE })
      .then(async (result) => {
        writeFileSync(join(outDir, 'report.json'), JSON.stringify(result));
        writeFileSync(join(outDir, 'report.html'), renderHtml(result));
        await renderPdf(result, join(outDir, 'report.pdf'));
        job.state = 'done';
        job.score = result.score;
      })
      .catch((err) => {
        job.state = 'failed';
        job.error = err instanceof UnsafeTargetError ? err.message : 'The audit could not finish. Check the address and try again.';
        console.error(job.id, err);
      })
      .finally(() => {
        running--;
        pump();
      });
  }
}

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.pdf': 'application/pdf', '.json': 'application/json' };

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/') return send(res, 200, home());
    if (req.method === 'GET' && url.pathname === '/healthz') return send(res, 200, 'ok', { 'content-type': 'text/plain' });
    if (req.method === 'POST' && url.pathname === '/audit') {
      const target = (new URLSearchParams(await readBody(req)).get('url') ?? '').trim();
      try {
        await assertSafeTarget(target, { allowPrivate: ALLOW_PRIVATE });
      } catch (err) {
        return send(res, 400, home(err instanceof UnsafeTargetError ? err.message : 'Enter a full address starting with https://', target));
      }
      const ip = (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0].trim() || req.socket.remoteAddress || '?';
      if (rateLimited(ip)) return send(res, 429, home('You have run several checks in the last hour. Try again later.', target));
      const job: Job = { id: randomUUID(), url: target, state: 'queued' };
      mkdirSync(join(DATA, job.id), { recursive: true });
      jobs.set(job.id, job);
      queue.push(job);
      pump();
      res.writeHead(303, { location: `/jobs/${job.id}` }).end();
      return;
    }
    const m = /^\/jobs\/([0-9a-f-]{36})(\/.*)?$/.exec(url.pathname);
    if (req.method === 'GET' && m) {
      const job = jobs.get(m[1]);
      if (!job) return send(res, 404, page('Not found', '<h1>Report not found</h1><p>Reports are kept while the server runs.</p>'));
      if (!m[2]) {
        if (job.state === 'done') return void res.writeHead(303, { location: `/jobs/${job.id}/report.html` }).end();
        if (job.state === 'failed') return send(res, 200, page('Check failed', `<h1>The check could not finish</h1><p class="err">${esc(job.error ?? '')}</p><p><a href="/">Try another address</a></p>`));
        return send(res, 200, page('Checking…', `<h1>Checking ${esc(job.url)}</h1><p>${job.state === 'queued' ? 'Waiting for a free checker…' : 'Loading pages and running checks. This usually takes under a minute.'}</p>`, true));
      }
      const rel = normalize(m[2]).replace(/^([/\\])+/, '');
      if (rel.startsWith('..') || !TYPES[extname(rel)]) return send(res, 404, 'Not found');
      const body = await readFile(join(DATA, job.id, rel)).catch(() => null);
      if (!body) return send(res, 404, 'Not found');
      res.writeHead(200, { 'content-type': TYPES[extname(rel)], 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'" });
      return void res.end(body);
    }
    send(res, 404, page('Not found', '<h1>Page not found</h1><p><a href="/">Start a website check</a></p>'));
  } catch (err) {
    console.error(err);
    send(res, 500, page('Error', '<h1>Something went wrong</h1>'));
  }
}).listen(PORT, () => console.log(`WebDoctor AI on http://localhost:${PORT} (engine: ${ENGINE})`));
