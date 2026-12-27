/**
 * Tiny static server for the test fixtures. Each fixture folder may contain a
 * `_server.json` describing headers, compression, cookies and special routes
 * (forced status codes, delays, generated binary files). Test-only code.
 */
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { AddressInfo, Socket } from 'node:net';
import selfsigned from 'selfsigned';

interface RouteConfig {
  status?: number;
  delayMs?: number;
  generate?: { bytes: number; type: string };
  headers?: Record<string, string>;
}

interface ServerConfig {
  headers?: Record<string, string>;
  compress?: boolean;
  cookies?: string[];
  prefixHeaders?: Record<string, Record<string, string>>;
  routes?: Record<string, RouteConfig>;
}

export interface FixtureServer {
  origin: string;
  close(): Promise<void>;
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

let cachedCert: { key: string; cert: string } | undefined;

async function testCertificate(): Promise<{ key: string; cert: string }> {
  if (!cachedCert) {
    const pems = await selfsigned.generate([{ name: 'commonName', value: 'localhost' }], {
      notAfterDate: new Date(Date.now() + 2 * 24 * 3600 * 1000),
      keySize: 2048,
    });
    cachedCert = { key: pems.private, cert: pems.cert };
  }
  return cachedCert;
}

function matchRoute(routes: Record<string, RouteConfig>, pathname: string): RouteConfig | undefined {
  if (routes[pathname]) return routes[pathname];
  for (const [pattern, cfg] of Object.entries(routes)) {
    if (pattern.includes('*')) {
      const re = new RegExp('^' + pattern.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
      if (re.test(pathname)) return cfg;
    }
  }
  return undefined;
}

export async function startFixtureServer(
  siteDir: string,
  opts: { https?: boolean } = {},
): Promise<FixtureServer> {
  siteDir = path.resolve(siteDir);
  const cfgPath = path.join(siteDir, '_server.json');
  const cfg: ServerConfig = fs.existsSync(cfgPath) ? JSON.parse(fs.readFileSync(cfgPath, 'utf8')) : {};
  const sockets = new Set<Socket>();
  const timers = new Set<NodeJS.Timeout>();

  const handler: http.RequestListener = (req, res) => {
    const url = new URL(req.url ?? '/', 'http://fixture.local');
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith('/')) pathname += 'index.html';
    const route = matchRoute(cfg.routes ?? {}, pathname) ?? {};

    const respond = () => {
      const headers: Record<string, string | string[]> = { ...(cfg.headers ?? {}) };
      for (const [prefix, h] of Object.entries(cfg.prefixHeaders ?? {})) {
        if (pathname.startsWith(prefix)) Object.assign(headers, h);
      }
      Object.assign(headers, route.headers ?? {});
      if (cfg.cookies?.length && pathname.endsWith('.html')) headers['Set-Cookie'] = cfg.cookies;

      let body: Buffer | undefined;
      let status = route.status ?? 200;
      if (route.generate) {
        body = Buffer.alloc(route.generate.bytes, 0x41);
        headers['Content-Type'] = route.generate.type;
      } else if (route.status && route.status >= 400) {
        body = Buffer.from(`<h1>${route.status}</h1>`);
        headers['Content-Type'] = 'text/html; charset=utf-8';
      } else {
        const filePath = path.join(siteDir, pathname);
        if (!filePath.startsWith(siteDir) || path.basename(filePath) === '_server.json' || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
          status = 404;
          body = Buffer.from('<h1>Not found</h1>');
          headers['Content-Type'] = 'text/html; charset=utf-8';
        } else {
          body = fs.readFileSync(filePath);
          headers['Content-Type'] = MIME[path.extname(filePath)] ?? 'application/octet-stream';
        }
      }

      const ctype = String(headers['Content-Type']);
      const accepts = String(req.headers['accept-encoding'] ?? '');
      if (cfg.compress && /text|javascript|json|xml|svg/.test(ctype) && accepts.includes('gzip')) {
        body = zlib.gzipSync(body);
        headers['Content-Encoding'] = 'gzip';
        headers['Vary'] = 'Accept-Encoding';
      }
      headers['Content-Length'] = String(body.length);
      res.writeHead(status, headers);
      res.end(req.method === 'HEAD' ? undefined : body);
    };

    if (route.delayMs) {
      const t = setTimeout(() => {
        timers.delete(t);
        if (!res.destroyed) respond();
      }, route.delayMs);
      timers.add(t);
    } else {
      respond();
    }
  };

  const server = opts.https
    ? https.createServer(await testCertificate(), handler)
    : http.createServer(handler);
  server.on('connection', (s: Socket) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });
  server.on('secureConnection', (s: Socket) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const origin = `${opts.https ? 'https' : 'http'}://127.0.0.1:${port}`;

  return {
    origin,
    close: () =>
      new Promise<void>((resolve) => {
        for (const t of timers) clearTimeout(t);
        for (const s of sockets) s.destroy();
        server.close(() => resolve());
      }),
  };
}
