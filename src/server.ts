/**
 * Web front end (ported from the WebDoctor AI cloud build): a form that queues
 * an audit, a status page that refreshes itself, and the finished HTML, PDF
 * and JSON reports. No framework. Put it behind a reverse proxy with TLS in
 * production (Render does this for you).
 *
 *   npm run serve            # development, runs src/server.ts with tsx
 *   npm run build && npm start   # production, runs dist/server.js
 */
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CSS, escapeHtml as esc, renderHtml } from './report/html.js';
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
  /** Trust the first X-Forwarded-For address (set when behind Render or another proxy). */
  trustProxy: boolean;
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
  };
}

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

function page(title: string, body: string, refresh = false): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${refresh ? '<meta http-equiv="refresh" content="3">' : ''}<title>${esc(title)}</title><style>${CSS}
form{display:flex;gap:10px;flex-wrap:wrap;margin:18px 0}input[type=url]{flex:1 1 320px;font:inherit;padding:12px 14px;border:2px solid var(--ink);border-radius:6px}
button{font:inherit;font-weight:700;padding:12px 20px;border:0;border-radius:6px;background:var(--green);color:#fff;cursor:pointer}button:focus-visible,input:focus-visible{outline:3px solid var(--high);outline-offset:2px}
.sr{position:absolute;left:-9999px}.err{color:var(--crit);font-weight:600}.links a{margin-right:18px;font-weight:600;color:var(--green)}</style></head><body><div class="sheet"><header class="mast"><div class="brand"><span class="rx" aria-hidden="true">℞</span> WebDoctor AI</div></header>${body}</div></body></html>`;
}

function homePage(error = '', value = ''): string {
  return page(
    'WebDoctor AI: free website check',
    `<h1 style="margin-top:32px">Check your website for problems that cost you customers</h1>
<p>Enter your web address. We check broken links and images, speed, search basics, security and accessibility, then explain each problem in plain language with how to fix it.</p>
<form method="post" action="/audit"><label class="sr" for="u">Website address</label>
<input id="u" type="url" name="url" required placeholder="https://www.yourbusiness.in" value="${esc(value)}"><button type="submit">Check my website</button></form>
${error ? `<p class="err" role="alert">${esc(error)}</p>` : ''}<p class="small">Only check sites you own or manage. We read public pages only, follow robots.txt and never submit forms.</p>`,
  );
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

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/') return send(res, 200, homePage());
      if (req.method === 'GET' && url.pathname === '/healthz') return send(res, 200, 'ok', { 'content-type': 'text/plain; charset=utf-8' });

      if (req.method === 'POST' && url.pathname === '/audit') {
        let target: string;
        try {
          target = (new URLSearchParams(await readBody(req)).get('url') ?? '').trim();
        } catch {
          return send(res, 413, homePage('That request was too large.'));
        }
        try {
          await assertSafeTarget(target, { allowPrivate: cfg.allowPrivate, allowedHosts: cfg.allowedHosts, resolve: cfg.resolve });
        } catch (err) {
          return send(res, 400, homePage(err instanceof UnsafeTargetError ? err.message : 'Enter a full address starting with https://', target));
        }
        const forwarded = cfg.trustProxy ? (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0].trim() : undefined;
        const ip = forwarded || req.socket.remoteAddress || 'unknown';
        if (rateLimited(ip)) return send(res, 429, homePage('You have run several checks in the last hour. Please try again later.', target));
        const job: Job = { id: randomUUID(), url: new URL(target).href, state: 'queued', createdAt: Date.now() };
        jobs.set(job.id, job);
        queue.push(job);
        pump();
        res.writeHead(303, { location: `/jobs/${job.id}` }).end();
        return;
      }

      const m = /^\/jobs\/([0-9a-f-]{36})(?:\/(report\.(?:html|pdf|json)))?$/.exec(url.pathname);
      if (req.method === 'GET' && m) {
        const job = jobs.get(m[1]);
        if (!job) return send(res, 404, page('Not found', '<h1>Report not found</h1><p>Reports are kept only while the server runs. <a href="/">Start a new check</a></p>'));
        const file = m[2];
        if (!file) {
          if (job.state === 'done') {
            return send(
              res,
              200,
              page(
                'Report ready',
                `<h1>Your report for ${esc(job.url)} is ready</h1><p>Overall score: <b>${job.score}/100</b></p><p class="links"><a href="/jobs/${job.id}/report.html">View report</a><a href="/jobs/${job.id}/report.pdf">Download PDF</a><a href="/jobs/${job.id}/report.json">JSON</a></p><p><a href="/">Check another site</a></p>`,
              ),
            );
          }
          if (job.state === 'failed') return send(res, 200, page('Check failed', `<h1>The check could not finish</h1><p class="err">${esc(job.error ?? '')}</p><p><a href="/">Try another address</a></p>`));
          return send(
            res,
            200,
            page('Checking…', `<h1>Checking ${esc(job.url)}</h1><p>${job.state === 'queued' ? 'Waiting for a free checker…' : 'Loading pages and running checks. This usually takes under a minute.'}</p>`, true),
          );
        }
        if (job.state !== 'done') return send(res, 404, 'Not ready', { 'content-type': 'text/plain; charset=utf-8' });
        const body = await fs.promises.readFile(path.join(cfg.dataDir, job.id, file)).catch(() => null);
        if (!body) return send(res, 404, 'Not found', { 'content-type': 'text/plain; charset=utf-8' });
        res.writeHead(200, {
          'content-type': FILE_TYPES[file],
          'x-content-type-options': 'nosniff',
          'referrer-policy': 'no-referrer',
          'content-security-policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
          ...(file === 'report.pdf' ? { 'content-disposition': 'inline; filename="webdoctor-report.pdf"' } : {}),
        });
        return void res.end(body);
      }
      send(res, 404, page('Not found', '<h1>Page not found</h1><p><a href="/">Start a website check</a></p>'));
    } catch (err) {
      console.error(err);
      if (!res.headersSent) send(res, 500, page('Error', '<h1>Something went wrong</h1>'));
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
  const port = Number(process.env.PORT ?? 8080);
  fs.mkdirSync(cfg.dataDir, { recursive: true });
  createWebServer(cfg).server.listen(port, () => {
    console.log(`WebDoctor AI on http://localhost:${port} (reports in ${cfg.dataDir}${cfg.allowPrivate ? ', private targets ALLOWED' : ''})`);
  });
}

