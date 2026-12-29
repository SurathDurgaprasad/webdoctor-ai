import type { AuditContext } from '../context.js';

const LOOKS_SECURE_FRAME = /frame-ancestors/i;

export function parseCookie(header: string): { name: string; secure: boolean; httpOnly: boolean; sameSite: boolean } {
  const parts = header.split(';').map((p) => p.trim());
  const name = (parts[0] ?? '').split('=')[0] ?? '';
  const attrs = parts.slice(1).map((p) => p.toLowerCase());
  return {
    name,
    secure: attrs.includes('secure'),
    httpOnly: attrs.includes('httponly'),
    sameSite: attrs.some((a) => a.startsWith('samesite=')),
  };
}

export function checkSecurity(ctx: AuditContext): void {
  const start = new URL(ctx.crawl.startUrl);
  if (start.protocol !== 'https:') {
    ctx.findings.add('security-no-https', { url: ctx.crawl.startUrl, detail: 'Page loaded over http://' });
  }

  for (const page of ctx.pages) {
    const url = page.url;
    const h = page.result.headers;
    const https = new URL(page.result.url).protocol === 'https:';

    if (https && !h['strict-transport-security']) ctx.findings.add('security-hsts-missing', { url });
    const csp = h['content-security-policy'] ?? '';
    if (!csp) ctx.findings.add('security-csp-missing', { url });
    if ((h['x-content-type-options'] ?? '').toLowerCase() !== 'nosniff') ctx.findings.add('security-xcto-missing', { url });
    if (!h['x-frame-options'] && !LOOKS_SECURE_FRAME.test(csp)) ctx.findings.add('security-frame-protection-missing', { url });
    if (!h['referrer-policy']) ctx.findings.add('security-referrer-policy-missing', { url });

    if (https) {
      const insecure = page.resources.filter((r) => r.url.startsWith('http:')).map((r) => r.url);
      const doc = page.dom.window.document;
      for (const f of Array.from(doc.querySelectorAll('form[action]'))) {
        const action = f.getAttribute('action') ?? '';
        if (action.startsWith('http:')) insecure.push(action);
      }
      if (insecure.length) ctx.findings.add('security-mixed-content', { url, detail: insecure.join(', ') });
    }

    for (const raw of page.result.setCookies) {
      const c = parseCookie(raw);
      const missing: string[] = [];
      if (https && !c.secure) missing.push('Secure');
      if (!c.httpOnly) missing.push('HttpOnly');
      if (!c.sameSite) missing.push('SameSite');
      if (missing.length) ctx.findings.add('security-cookie-flags', { url, detail: `Cookie "${c.name}" is missing ${missing.join(', ')}` });
    }
  }
}
