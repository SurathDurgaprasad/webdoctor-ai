import { snippet, type StaticCheck } from './context.ts';
import type { Finding } from '../types.ts';

export const performanceCheck: StaticCheck = (page, doc) => {
  const findings: Finding[] = [];
  if (page.loadMs > 1500) {
    findings.push({ rule: 'slow-server', category: 'performance', severity: page.loadMs > 3000 ? 'high' : 'medium', pageUrl: page.url, detail: `Server took ${Math.round(page.loadMs)} ms to send the page` });
  }
  if (page.bytes > 20_000 && !page.headers['content-encoding']) {
    findings.push({ rule: 'no-compression', category: 'performance', severity: 'low', pageUrl: page.url, detail: `HTML (${(page.bytes / 1024).toFixed(0)} KB) is sent without gzip/brotli compression` });
  }
  const blocking = (Array.from(doc.querySelectorAll('head script[src]')) as HTMLScriptElement[]).filter((s) => !s.async && !s.defer && s.type !== 'module');
  if (blocking.length) {
    findings.push({ rule: 'render-blocking-scripts', category: 'performance', severity: blocking.length > 2 ? 'medium' : 'low', pageUrl: page.url, detail: `${blocking.length} script(s) in <head> block the page from showing until they download`, evidence: blocking.slice(0, 3).map((s) => snippet(s)).join('\n') });
  }
  return findings;
};
