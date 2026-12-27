import { assertSafeTarget } from './safety.ts';
import type { FetchedPage } from './types.ts';

export interface FetchOpts {
  allowPrivate: boolean;
  allowedHosts?: string[];
  userAgent: string;
  timeoutMs: number;
}

export interface FetchOutcome {
  url: string;
  status: number;
  body?: Buffer;
  headers: Record<string, string>;
  error?: string;
  ms: number;
}

/**
 * GET with manual redirect handling so every hop is re-checked against the
 * SSRF guard. Status 0 means a network error (DNS, refused, timeout).
 */
export async function safeFetch(rawUrl: string, opts: FetchOpts, method: 'GET' | 'HEAD' = 'GET'): Promise<FetchOutcome> {
  const t0 = performance.now();
  let current = rawUrl;
  for (let hop = 0; hop < 6; hop++) {
    try {
      await assertSafeTarget(current, opts);
      const res = await fetch(current, {
        method,
        redirect: 'manual',
        headers: { 'user-agent': opts.userAgent, accept: '*/*' },
        signal: AbortSignal.timeout(opts.timeoutMs),
      });
      const headers: Record<string, string> = {};
      res.headers.forEach((v, k) => (headers[k] = v));
      if (res.status >= 300 && res.status < 400 && headers.location) {
        current = new URL(headers.location, current).toString();
        continue;
      }
      const body = method === 'GET' ? Buffer.from(await res.arrayBuffer()) : undefined;
      return { url: current, status: res.status, body, headers, ms: performance.now() - t0 };
    } catch (err) {
      return { url: current, status: 0, headers: {}, error: (err as Error).message, ms: performance.now() - t0 };
    }
  }
  return { url: current, status: 0, headers: {}, error: 'Too many redirects', ms: performance.now() - t0 };
}

export async function fetchPage(url: string, opts: FetchOpts): Promise<FetchedPage> {
  const r = await safeFetch(url, opts);
  return {
    url: r.url,
    status: r.status,
    html: r.body ? r.body.toString('utf8') : '',
    bytes: r.body?.length ?? 0,
    loadMs: r.ms,
    headers: r.headers,
  };
}

/** Minimal robots.txt support: honours Disallow lines for `*` and our agent. */
export async function loadRobots(origin: string, opts: FetchOpts): Promise<(path: string) => boolean> {
  const r = await safeFetch(new URL('/robots.txt', origin).toString(), opts);
  if (r.status !== 200 || !r.body) return () => true;
  const disallow: string[] = [];
  let applies = false;
  for (const line of r.body.toString('utf8').split(/\r?\n/)) {
    const [k, ...rest] = line.split(':');
    const v = rest.join(':').trim();
    const key = k.trim().toLowerCase();
    if (key === 'user-agent') applies = v === '*' || /webdoctor/i.test(v);
    else if (key === 'disallow' && applies && v) disallow.push(v);
  }
  return (path: string) => !disallow.some((d) => path.startsWith(d));
}
