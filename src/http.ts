/**
 * Small HTTP client built on node:http/https so we can see raw headers
 * (including every Set-Cookie), the bytes actually transferred, and the
 * Content-Encoding, and so that self-signed certificates can be allowed for
 * local testing.
 */
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import { isIP } from 'node:net';
import { isPrivateAddress, publicOnlyLookup } from './safety.js';

export interface FetchResult {
  /** URL that was requested first. */
  requestedUrl: string;
  /** Final URL after redirects. */
  url: string;
  status: number;
  headers: Record<string, string>;
  setCookies: string[];
  /** Decoded body (empty for HEAD). */
  body: Buffer;
  /** Bytes on the wire (compressed size), or Content-Length for HEAD. */
  transferBytes: number;
  contentEncoding?: string;
  timeMs: number;
  redirects: string[];
  error?: 'timeout' | 'network';
  errorMessage?: string;
}

export interface FetchOptions {
  method?: 'GET' | 'HEAD';
  timeoutMs: number;
  insecureTls?: boolean;
  userAgent: string;
  maxRedirects?: number;
  maxBodyBytes?: number;
  /** Refuse hosts that are or resolve to private/loopback addresses (SSRF guard for the web server). */
  blockPrivate?: boolean;
}

function once(url: URL, opts: FetchOptions): Promise<Omit<FetchResult, 'requestedUrl' | 'redirects' | 'url'> & { location?: string }> {
  if (opts.blockPrivate) {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (isIP(host) && isPrivateAddress(host)) {
      return Promise.resolve({
        status: 0,
        headers: {},
        setCookies: [],
        body: Buffer.alloc(0),
        transferBytes: 0,
        timeMs: 0,
        error: 'network',
        errorMessage: `Refused: ${host} is a private address`,
      });
    }
  }
  return new Promise((resolve) => {
    const started = performance.now();
    const lib = url.protocol === 'https:' ? https : http;
    let settled = false;
    const finish = (r: Omit<FetchResult, 'requestedUrl' | 'redirects' | 'url'> & { location?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(r);
    };
    const fail = (error: 'timeout' | 'network', message: string) =>
      finish({
        status: 0,
        headers: {},
        setCookies: [],
        body: Buffer.alloc(0),
        transferBytes: 0,
        timeMs: Math.round(performance.now() - started),
        error,
        errorMessage: message,
      });

    const req = lib.request(
      url,
      {
        method: opts.method ?? 'GET',
        headers: {
          'User-Agent': opts.userAgent,
          Accept: '*/*',
          'Accept-Encoding': 'gzip, deflate, br',
        },
        rejectUnauthorized: !opts.insecureTls,
        agent: false,
        ...(opts.blockPrivate ? { lookup: publicOnlyLookup as unknown as http.RequestOptions['lookup'] } : {}),
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        const max = opts.maxBodyBytes ?? 20 * 1024 * 1024;
        res.on('data', (c: Buffer) => {
          size += c.length;
          if (size <= max) chunks.push(c);
        });
        res.on('error', (e) => fail('network', e.message));
        res.on('end', () => {
          const headers: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) {
            if (v === undefined) continue;
            headers[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v);
          }
          const raw = Buffer.concat(chunks);
          const enc = headers['content-encoding']?.toLowerCase();
          let body = raw;
          try {
            if (enc === 'gzip' || enc === 'x-gzip') body = zlib.gunzipSync(raw);
            else if (enc === 'deflate') body = zlib.inflateSync(raw);
            else if (enc === 'br') body = zlib.brotliDecompressSync(raw);
          } catch {
            body = raw;
          }
          const declared = Number(headers['content-length']);
          finish({
            status: res.statusCode ?? 0,
            headers,
            setCookies: (res.headers['set-cookie'] as string[] | undefined) ?? [],
            body,
            transferBytes: opts.method === 'HEAD' ? (Number.isFinite(declared) ? declared : 0) : size,
            contentEncoding: enc,
            timeMs: Math.round(performance.now() - started),
            location: headers['location'],
          });
        });
      },
    );
    const timer = setTimeout(() => {
      fail('timeout', `No response within ${opts.timeoutMs} ms`);
      req.destroy();
    }, opts.timeoutMs);
    req.on('error', (e) => fail('network', e.message));
    req.end();
  });
}

export async function fetchUrl(input: string, opts: FetchOptions): Promise<FetchResult> {
  const redirects: string[] = [];
  let current = new URL(input);
  const maxRedirects = opts.maxRedirects ?? 5;
  let totalTime = 0;
  for (;;) {
    const r = await once(current, opts);
    totalTime += r.timeMs;
    if (r.status >= 300 && r.status < 400 && r.location && redirects.length < maxRedirects) {
      let next: URL;
      try {
        next = new URL(r.location, current);
      } catch {
        next = current;
      }
      if (next !== current && (next.protocol === 'http:' || next.protocol === 'https:')) {
        redirects.push(current.href);
        current = next;
        continue;
      }
    }
    const { location: _ignored, ...rest } = r;
    return { ...rest, timeMs: totalTime, requestedUrl: input, url: current.href, redirects };
  }
}
