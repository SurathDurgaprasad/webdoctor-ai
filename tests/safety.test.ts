import { describe, it, expect } from 'vitest';
import { assertSafeTarget, isPrivateAddress, UnsafeTargetError } from '../src/safety.js';
import { fetchUrl } from '../src/http.js';

describe('isPrivateAddress', () => {
  it('flags loopback, private, link-local, CGNAT and multicast addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '[::1]']) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
  });

  it('accepts public addresses', () => {
    for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '100.128.0.1', '2606:4700::1111']) {
      expect(isPrivateAddress(ip), ip).toBe(false);
    }
  });
});

describe('assertSafeTarget', () => {
  const publicDns = async () => ['93.184.215.14'];
  const privateDns = async () => ['10.0.0.5'];

  it('accepts a public https address', async () => {
    const u = await assertSafeTarget('https://www.example.com/', { allowPrivate: false, resolve: publicDns });
    expect(u.hostname).toBe('www.example.com');
  });

  it('refuses other schemes, embedded credentials and unparseable input', async () => {
    for (const bad of ['ftp://example.com/', 'file:///etc/passwd', 'https://user:pw@example.com/', 'not a url']) {
      await expect(assertSafeTarget(bad, { allowPrivate: false, resolve: publicDns }), bad).rejects.toBeInstanceOf(UnsafeTargetError);
    }
  });

  it('refuses hosts that are or resolve to private addresses', async () => {
    await expect(assertSafeTarget('http://127.0.0.1:8080/', { allowPrivate: false })).rejects.toBeInstanceOf(UnsafeTargetError);
    await expect(assertSafeTarget('http://[::1]/', { allowPrivate: false })).rejects.toBeInstanceOf(UnsafeTargetError);
    await expect(assertSafeTarget('https://intranet.example.com/', { allowPrivate: false, resolve: privateDns })).rejects.toThrow(/private or local/);
  });

  it('allows private targets only when asked to', async () => {
    const u = await assertSafeTarget('http://127.0.0.1:8080/', { allowPrivate: true });
    expect(u.port).toBe('8080');
  });

  it('enforces the host allow-list', async () => {
    await expect(assertSafeTarget('https://other.example.com/', { allowPrivate: false, allowedHosts: ['www.example.com'], resolve: publicDns })).rejects.toThrow(/not on the list/);
  });

  it('reports an unknown host in plain words', async () => {
    const fail = async () => {
      throw new Error('ENOTFOUND');
    };
    await expect(assertSafeTarget('https://no-such-site.example/', { allowPrivate: false, resolve: fail })).rejects.toThrow(/could not find a website/);
  });
});

describe('fetchUrl with blockPrivate', () => {
  it('refuses a loopback address before connecting', async () => {
    const r = await fetchUrl('http://127.0.0.1:9/', { timeoutMs: 1000, userAgent: 'test', blockPrivate: true });
    expect(r.error).toBe('network');
    expect(r.errorMessage).toMatch(/Refused/);
  });

  it('refuses a name that resolves to loopback', async () => {
    const r = await fetchUrl('http://localhost:9/', { timeoutMs: 1000, userAgent: 'test', blockPrivate: true });
    expect(r.error).toBe('network');
    expect(r.errorMessage).toMatch(/private address/);
  });
});
