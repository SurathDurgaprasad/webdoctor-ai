/**
 * PDF report. First choice: print the HTML report with Playwright's Chromium
 * (the default browser, a cached ms-playwright revision, or
 * WEBDOCTOR_CHROMIUM_PATH). If no Chromium can start, a plainer PDF is built
 * with pdfkit, which needs no browser.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { CATEGORIES, type Report, type Severity } from '../types.js';
import { CATEGORY_LABEL, SEVERITY_LABEL, diagnosis, verdict } from './html.js';

export type PdfEngine = 'chromium' | 'pdfkit';

export interface PdfOptions {
  /** Skip Chromium and use the pdfkit fallback (used by the tests). */
  forceFallback?: boolean;
}

/** Folders where Playwright keeps downloaded browsers, for this OS. */
export function playwrightCacheDirs(): string[] {
  const dirs: string[] = [];
  if (process.env.PLAYWRIGHT_BROWSERS_PATH) dirs.push(process.env.PLAYWRIGHT_BROWSERS_PATH);
  if (process.platform === 'win32') dirs.push(path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'ms-playwright'));
  else if (process.platform === 'darwin') dirs.push(path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright'));
  else dirs.push(path.join(process.env.XDG_CACHE_HOME ?? path.join(os.homedir(), '.cache'), 'ms-playwright'));
  return dirs;
}

const EXECUTABLES = [
  ['chrome-win', 'chrome.exe'],
  ['chrome-win64', 'chrome.exe'],
  ['chrome-headless-shell-win64', 'chrome-headless-shell.exe'],
  ['chrome-linux', 'chrome'],
  ['chrome-linux64', 'chrome'],
  ['chrome-headless-shell-linux64', 'chrome-headless-shell'],
  ['chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'],
  ['chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'],
  ['chrome-headless-shell-mac-arm64', 'chrome-headless-shell'],
  ['chrome-headless-shell-mac-x64', 'chrome-headless-shell'],
];

/** Any cached chromium-* or chromium_headless_shell-* executable, newest revision first. */
export function findCachedChromium(): string | undefined {
  for (const dir of playwrightCacheDirs()) {
    let entries: string[];
    try {
      entries = fs.readdirSync(dir);
    } catch {
      continue;
    }
    const revs = entries
      .filter((e) => /^chromium(_headless_shell)?-\d+$/.test(e))
      .sort((a, b) => Number(b.split('-').pop()) - Number(a.split('-').pop()));
    for (const rev of revs) {
      for (const parts of EXECUTABLES) {
        const exe = path.join(dir, rev, ...parts);
        if (fs.existsSync(exe)) return exe;
      }
    }
  }
  return undefined;
}

async function printWithChromium(html: string, outPath: string): Promise<void> {
  const { chromium } = await import('playwright');
  const candidates: (string | undefined)[] = [process.env.WEBDOCTOR_CHROMIUM_PATH || undefined, undefined, findCachedChromium()];
  let lastError: unknown;
  for (const executablePath of [...new Set(candidates)]) {
    if (executablePath !== undefined && !fs.existsSync(executablePath)) continue;
    let browser;
    try {
      browser = await chromium.launch(executablePath ? { executablePath } : {});
    } catch (err) {
      lastError = err;
      continue;
    }
    try {
      const page = await browser.newPage();
      await page.setContent(html, { waitUntil: 'load' });
      // Open every "Where we found it" list so the PDF shows the details.
      await page.evaluate(() => document.querySelectorAll('details').forEach((d) => d.setAttribute('open', '')));
      await page.emulateMedia({ media: 'print' });
      await page.pdf({ path: outPath, format: 'A4', printBackground: true, margin: { top: '14mm', bottom: '14mm', left: '12mm', right: '12mm' } });
      return;
    } finally {
      await browser.close();
    }
  }
  throw lastError ?? new Error('No Chromium found');
}

const COLORS: Record<Severity, string> = { critical: '#a3122f', high: '#c2410c', medium: '#8a6100', low: '#53627a', info: '#53627a' };

function printWithPdfkit(report: Report, outPath: string): Promise<void> {
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `Website health report: ${report.target}` } });
  const done = new Promise<void>((resolve, reject) => {
    const stream = fs.createWriteStream(outPath);
    stream.on('finish', () => resolve());
    stream.on('error', reject);
    doc.pipe(stream);
  });
  const ink = '#16233a';
  const ink2 = '#4a5872';
  let host = report.target;
  try {
    host = new URL(report.target).host;
  } catch {
    /* keep the raw target */
  }
  doc.fillColor('#0f7b5f').fontSize(12).text('WebDoctor AI', { continued: true }).fillColor(ink2).text(`   ${report.finishedAt.slice(0, 10)}`);
  doc.moveDown(1.2).fillColor(ink2).fontSize(11).text('Website health report for');
  doc.fillColor(ink).fontSize(26).text(host);
  doc.fillColor(ink2).fontSize(10).text(report.target);
  doc.moveDown(0.8).fillColor(ink).fontSize(40).text(`${report.scores.overall}/100`, { continued: true }).fontSize(14).fillColor(COLORS.high).text(`   ${verdict(report.scores.overall)}`);
  doc.moveDown(0.6).fillColor(ink).fontSize(12).text(diagnosis(report), { lineGap: 3 });
  doc.moveDown(0.6).fontSize(10.5);
  for (const c of CATEGORIES) doc.fillColor(ink).text(`${CATEGORY_LABEL[c]}: ${report.scores[c]}/100`);
  doc.moveDown(1);
  for (const f of report.findings) {
    if (doc.y > 680) doc.addPage();
    doc.fillColor(COLORS[f.severity]).fontSize(10).text(`${SEVERITY_LABEL[f.severity].toUpperCase()} · ${CATEGORY_LABEL[f.category]}`);
    doc.fillColor(ink).fontSize(14).text(f.title);
    doc.moveDown(0.3).fillColor(ink).fontSize(10.5).text(`Why it matters: ${f.why}`, { lineGap: 2 });
    doc.moveDown(0.2).text(`How to fix it: ${f.fix}`, { lineGap: 2 });
    doc.moveDown(0.2).fillColor(ink2).fontSize(9);
    for (const a of f.affected.slice(0, 10)) doc.text(`• ${a.url}${a.detail ? `  (${a.detail})` : ''}`);
    if (f.affected.length > 10) doc.text(`and ${f.affected.length - 10} more (see report.json)`);
    doc.moveDown(1);
  }
  doc.fillColor(ink2).fontSize(9).text(`Generated ${report.finishedAt}. ${report.pages.length} page(s) checked.`);
  doc.end();
  return done;
}

/** Writes the PDF and returns which engine made it. */
export async function writePdf(report: Report, html: string, outPath: string, options: PdfOptions = {}): Promise<PdfEngine> {
  if (!options.forceFallback) {
    try {
      await printWithChromium(html, outPath);
      return 'chromium';
    } catch {
      /* fall back to pdfkit */
    }
  }
  await printWithPdfkit(report, outPath);
  return 'pdfkit';
}
