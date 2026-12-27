import type { AuditContext } from '../context.js';

export function checkLinks(ctx: AuditContext): void {
  for (const [url, foundOn] of ctx.linkRefs) {
    const res = ctx.linkResults.get(url);
    if (!res) continue;
    if (res.error === 'timeout') {
      ctx.findings.add('link-timeout', { url, detail: res.errorMessage ?? 'Timed out', foundOn });
    } else if (res.error === 'network') {
      ctx.findings.add('link-unreachable', { url, detail: res.errorMessage ?? 'Connection failed', foundOn });
    } else if (res.status >= 400) {
      ctx.findings.add('link-broken', { url, detail: `HTTP ${res.status}`, foundOn });
    }
  }
}
