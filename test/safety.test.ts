import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertSafeTarget, isPrivateAddress, UnsafeTargetError } from '../src/safety.ts';

test('private and loopback addresses are detected', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '0.0.0.0']) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700::1111', '172.32.0.1']) assert.equal(isPrivateAddress(ip), false, ip);
});

test('non-http schemes, credentials and private hosts are refused', async () => {
  const refused = ['file:///etc/passwd', 'ftp://x.org', 'javascript:alert(1)', 'http://user:pw@example.com', 'http://127.0.0.1/', 'http://169.254.169.254/latest/meta-data', 'http://[::1]/', 'not a url'];
  for (const u of refused) await assert.rejects(assertSafeTarget(u, { allowPrivate: false }), UnsafeTargetError, u);
});

test('allowPrivate opens loopback for your own fixture, allow-list still applies', async () => {
  await assertSafeTarget('http://127.0.0.1:4173/', { allowPrivate: true });
  await assert.rejects(assertSafeTarget('http://127.0.0.1/', { allowPrivate: true, allowedHosts: ['example.com'] }), UnsafeTargetError);
});

test('an unknown domain gets a clear message, not a crash', async () => {
  await assert.rejects(assertSafeTarget('https://no-such-host.invalid/', { allowPrivate: false }), /could not find a website/);
});
