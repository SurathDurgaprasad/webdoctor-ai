import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/** Thrown when a URL is not allowed to be audited. */
export class UnsafeTargetError extends Error {}

function isPrivateV4(ip: string): boolean {
  const p = ip.split('.').map(Number);
  return (
    p[0] === 10 ||
    p[0] === 127 ||
    p[0] === 0 ||
    (p[0] === 169 && p[1] === 254) ||
    (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
    (p[0] === 192 && p[1] === 168) ||
    (p[0] === 100 && p[1] >= 64 && p[1] <= 127) ||
    p[0] >= 224
  );
}

function isPrivateV6(ip: string): boolean {
  const l = ip.toLowerCase();
  if (l.startsWith('::ffff:')) return isPrivateV4(l.slice(7));
  return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80');
}

export function isPrivateAddress(ip: string): boolean {
  return isIP(ip) === 6 ? isPrivateV6(ip) : isPrivateV4(ip);
}

/**
 * Validates an audit target. Blocks non-http(s) schemes and, unless
 * allowPrivate is set, any host that resolves to a private/loopback address
 * (SSRF protection for the hosted web form).
 */
export async function assertSafeTarget(
  raw: string,
  opts: { allowPrivate: boolean; allowedHosts?: string[] },
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeTargetError(`Not a valid URL: ${raw}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new UnsafeTargetError(`Only http and https URLs can be audited (got ${url.protocol})`);
  }
  if (url.username || url.password) {
    throw new UnsafeTargetError('URLs with embedded credentials are not accepted');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (opts.allowedHosts && opts.allowedHosts.length && !opts.allowedHosts.includes(host)) {
    throw new UnsafeTargetError(`Host ${host} is not on the allow-list`);
  }
  if (!opts.allowPrivate) {
    let addrs: { address: string }[];
    try {
      addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
    } catch {
      throw new UnsafeTargetError(`We could not find a website at ${host}. Check the spelling of the address.`);
    }
    if (addrs.some((a) => isPrivateAddress(a.address))) {
      throw new UnsafeTargetError(`Host ${host} resolves to a private address`);
    }
  }
  return url;
}
