import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';
import type { Finding } from '../types.ts';

/** Mobile Lighthouse performance run on one URL using the same Chromium build Playwright uses. */
export async function lighthouseFindings(url: string, chromePath: string): Promise<Finding[]> {
  const chrome = await chromeLauncher.launch({ chromePath, chromeFlags: ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const result = await lighthouse(url, { port: chrome.port, onlyCategories: ['performance'], output: 'json', logLevel: 'error' });
    const lhr = result?.lhr;
    if (!lhr) return [];
    const score = Math.round((lhr.categories.performance.score ?? 0) * 100);
    const a = lhr.audits;
    const metrics = ['first-contentful-paint', 'largest-contentful-paint', 'total-blocking-time', 'cumulative-layout-shift', 'speed-index']
      .map((k) => `${a[k]?.title}: ${a[k]?.displayValue}`)
      .join('\n');
    if (score >= 90) return [];
    return [{ rule: 'lighthouse-performance', category: 'performance', severity: score < 50 ? 'high' : 'medium', pageUrl: url, detail: `Lighthouse mobile performance score ${score}/100`, evidence: metrics }];
  } finally {
    await chrome.kill();
  }
}
