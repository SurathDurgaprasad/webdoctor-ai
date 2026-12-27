import type { StaticCheck } from './context.ts';
import type { Finding } from '../types.ts';

export const seoCheck: StaticCheck = (page, doc) => {
  const findings: Finding[] = [];
  const title = doc.querySelector('title')?.textContent?.trim() ?? '';
  if (!title) findings.push({ rule: 'missing-title', category: 'seo', severity: 'high', pageUrl: page.url, detail: 'Page has no <title>' });
  else if (title.length > 65) findings.push({ rule: 'long-title', category: 'seo', severity: 'low', pageUrl: page.url, detail: `Title is ${title.length} characters; Google cuts it off near 60`, evidence: title });
  const desc = doc.querySelector('meta[name="description"]')?.getAttribute('content')?.trim();
  if (!desc) findings.push({ rule: 'missing-meta-description', category: 'seo', severity: 'medium', pageUrl: page.url, detail: 'No meta description: search engines pick a random snippet' });
  const h1s = doc.querySelectorAll('h1').length;
  if (h1s === 0) findings.push({ rule: 'missing-h1', category: 'seo', severity: 'low', pageUrl: page.url, detail: 'Page has no main heading (<h1>)' });
  if (h1s > 1) findings.push({ rule: 'multiple-h1', category: 'seo', severity: 'low', pageUrl: page.url, detail: `Page has ${h1s} <h1> headings` });
  return findings;
};
