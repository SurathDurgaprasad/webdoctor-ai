/**
 * SSRF protection for the hosted web form (ported from the WebDoctor AI cloud
 * build). The CLI does not use it by default, because auditing your own local
 * site is a normal CLI use; the server turns it on unless
 * WEBDOCTOR_ALLOW_PRIVATE=1.
 */
import dns from 'node:dns';
import { isIP } from 'node:net';

/** Thrown when a URL may not be audited. */
export class UnsafeTargetError extends Error {}

function isPrivateV4(ip: string): boolean {
  const p = ip.split('.').map(Number);
  return (
    p[0] === 10 ||
    p[0] === 127 ||
    p[0] === 0 ||
    (p[0] === 169 && p[1] === 254) || // link-local, cloud metadata
    (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
    (p[0] === 192 && p[1] === 168) ||
    (p[0] === 100 && p[1] >= 64 && p[1] <= 127) || // CGNAT
    (p[0] === 198 && (p[1] === 18 || p[1] === 19)) || // benchmarking
    p[0] >= 224 // multicast and reserved
  );
}

function isPrivateV6(ip: string): boolean {
  const l = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (l.startsWith('::ffff:')) {
    const rest = l.slice(7);
    if (isIP(rest) === 4) return isPrivateV4(rest);
    // ::ffff:7f00:1 style (hex) - treat as private rather than parse it.
    return true;
  }
  return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') || /^fe[89ab]/.test(l) || l.startsWith('ff');
}

/** True for loopback, private, link-local, CGNAT, multicast and other non-public addresses. */
export function isPrivateAddress(ip: string): boolean {
  const bare = ip.replace(/^\[|\]$/g, '');
  const v = isIP(bare);
  if (v === 6) return isPrivateV6(bare);
  if (v === 4) return isPrivateV4(bare);
  return true; // not an IP at all: refuse
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void;

/**
 * A drop-in for dns.lookup that fails when a host resolves to a non-public
 * address. Passed to http(s).request, it re-checks every connection,
 * including each redirect hop, and closes the DNS-rebinding gap between
 * "check" and "connect".
 */
export function publicOnlyLookup(hostname: string, options: dns.LookupOptions, callback: LookupCallback): void {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '');
    const list = addresses as dns.LookupAddress[];
    const bad = list.find((a) => isPrivateAddress(a.address));
    if (bad || list.length === 0) {
      const e = new Error(`Refused: ${hostname} resolves to a private address`) as NodeJS.ErrnoException;
      e.code = 'EPRIVATE';
      return callback(e, '');
    }
    if (options.all) return callback(null, list);
    return callback(null, list[0].address, list[0].family);
  });
}

/**
 * Validates an audit target before it is queued: http(s) only, no embedded
 * credentials, optional host allow-list, and (unless allowPrivate) no host
 * that resolves to a private address.
 */
export async function assertSafeTarget(
  raw: string,
  opts: { allowPrivate: boolean; allowedHosts?: string[]; resolve?: (host: string) => Promise<string[]> },
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeTargetError('Enter a full address starting with https://, for example https://www.yourbusiness.in');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new UnsafeTargetError(`Only http and https addresses can be checked (got ${url.protocol})`);
  }
  if (url.username || url.password) throw new UnsafeTargetError('Addresses with a user name or password in them are not accepted');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (opts.allowedHosts?.length && !opts.allowedHosts.includes(host)) {
    throw new UnsafeTargetError(`${host} is not on the list of sites this service may check`);
  }
  if (!opts.allowPrivate) {
    let addrs: string[];
    try {
      addrs = isIP(host)
        ? [host]
        : await (opts.resolve ?? (async (h: string) => (await dns.promises.lookup(h, { all: true })).map((a) => a.address)))(host);
    } catch {
      throw new UnsafeTargetError(`We could not find a website at ${host}. Check the spelling of the address.`);
    }
    if (!addrs.length || addrs.some(isPrivateAddress)) throw new UnsafeTargetError(`${host} is a private or local address, which this service does not check`);
  }
  return url;
}
