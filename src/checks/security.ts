import { snippet, type StaticCheck } from './context.ts';
import type { Finding } from '../types.ts';

export const securityCheck: StaticCheck = (page, doc) => {
  const findings: Finding[] = [];
  const u = new URL(page.url);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol === 'http:' && !local) {
    findings.push({ rule: 'no-https', category: 'seo', severity: 'high', pageUrl: page.url, detail: 'Page is served over plain HTTP: browsers mark it "Not secure"' });
  }
  for (const form of Array.from(doc.querySelectorAll('form'))) {
    const action = (form as HTMLFormElement).action;
    const hasPassword = !!form.querySelector('input[type="password"]');
    if (action.startsWith('http:') && !local && (hasPassword || u.protocol === 'https:')) {
      findings.push({ rule: 'insecure-form', category: 'seo', severity: 'high', pageUrl: page.url, detail: `Form sends data unencrypted to ${action}`, evidence: snippet(form) });
    }
  }
  if (u.protocol === 'https:') {
    const mixed = Array.from(doc.querySelectorAll('img[src^="http:"], script[src^="http:"], link[href^="http:"][rel~="stylesheet"], iframe[src^="http:"]'));
    if (mixed.length) {
      findings.push({ rule: 'mixed-content', category: 'seo', severity: 'medium', pageUrl: page.url, detail: `${mixed.length} resource(s) load over HTTP on an HTTPS page`, evidence: mixed.slice(0, 3).map((e) => snippet(e)).join('\n') });
    }
  }
  return findings;
};
