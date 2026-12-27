/**
 * Vitest setup file: refuses any outgoing TCP/TLS connection that is not to a
 * loopback address, so the suite can never make a real network call.
 */
import net from 'node:net';
import tls from 'node:tls';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const netCjs = require('node:net') as typeof net;
const tlsCjs = require('node:tls') as typeof tls;

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export const blockedAttempts: string[] = [];

function hostOf(args: unknown[]): string | undefined {
  const [a, b] = args;
  if (a && typeof a === 'object') {
    const o = a as { host?: string; path?: string };
    if (o.path) return undefined; // pipes / unix sockets are local
    return o.host ?? 'localhost';
  }
  if (typeof a === 'number') return typeof b === 'string' ? b : 'localhost';
  return undefined;
}

function guard<T extends (...args: any[]) => any>(fn: T, label: string): T {
  return function (this: unknown, ...args: unknown[]) {
    const host = hostOf(args);
    if (host !== undefined && !LOOPBACK.has(host)) {
      blockedAttempts.push(`${label}:${host}`);
      throw new Error(`Test network guard: blocked connection to non-loopback host "${host}"`);
    }
    return fn.apply(this, args);
  } as T;
}

for (const mod of [netCjs]) {
  mod.connect = guard(mod.connect, 'net');
  mod.createConnection = guard(mod.createConnection, 'net');
}
tlsCjs.connect = guard(tlsCjs.connect, 'tls');
// http.Agent captured net.createConnection at load time, so patch it directly.
const httpCjs = require('node:http') as typeof import('node:http');
httpCjs.Agent.prototype.createConnection = guard(httpCjs.Agent.prototype.createConnection, 'http');
