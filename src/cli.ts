#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Command, InvalidArgumentError } from 'commander';
import { createRequire } from 'node:module';
import { CATEGORIES } from './types.js';

// Heavy modules (jsdom, axe-core, Playwright) are imported lazily, after the
// arguments are validated, so usage errors are reported instantly.
const VERSION: string = (createRequire(import.meta.url)('../package.json') as { version: string }).version;

const FORMATS = ['html', 'pdf', 'json'] as const;
type Format = (typeof FORMATS)[number];

class UsageError extends Error {}

function positiveInt(value: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new InvalidArgumentError('must be a positive whole number');
  return n;
}

function parseFormats(value: string): Format[] {
  const list = value.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  for (const f of list) {
    if (!(FORMATS as readonly string[]).includes(f)) throw new UsageError(`Unknown format "${f}". Use any of: ${FORMATS.join(', ')}`);
  }
  return [...new Set(list)] as Format[];
}

function parseTarget(value: string): string {
  try {
    const u = new URL(value);
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.href;
  } catch {
    /* fall through */
  }
  throw new UsageError(`"${value}" is not a valid http(s) URL, e.g. https://example.com`);
}

const program = new Command();
program.name('webdoctor').description('Audit a website for broken links, images, speed, SEO, security and accessibility.').version(VERSION);

program
  .command('audit')
  .argument('<url>', 'start URL, e.g. https://example.com')
  .option('-o, --out <dir>', 'output folder', 'report')
  .option('-f, --format <list>', 'comma-separated: html,pdf,json', 'html,json')
  .option('--max-pages <n>', 'maximum pages to crawl', positiveInt, 20)
  .option('--timeout <ms>', 'per-request timeout in milliseconds', positiveInt, 10000)
  .option('--concurrency <n>', 'parallel requests', positiveInt, 6)
  .option('--no-links', 'skip checking <a href> targets')
  .option('--no-external', 'do not request links or files on other domains')
  .option('--insecure', 'accept self-signed TLS certificates (local testing only)', false)
  .option('--fail-under <score>', 'exit with code 1 if the overall score is below this', Number)
  .option('-q, --quiet', 'only print the summary', false)
  .action(async (url: string, opts) => {
    const target = parseTarget(url);
    const formats = parseFormats(opts.format);
    const { runAudit } = await import('./audit.js');
    const { renderHtml, CATEGORY_LABEL } = await import('./report/html.js');
    const { toJson } = await import('./report/json.js');
    const { writePdf } = await import('./report/pdf.js');
    const outDir = path.resolve(opts.out);
    const log = (m: string) => {
      if (!opts.quiet) process.stdout.write(`  ${m}\n`);
    };

    process.stdout.write(`webdoctor ${VERSION}: auditing ${target}\n`);
    const report = await runAudit(target, {
      maxPages: opts.maxPages,
      timeoutMs: opts.timeout,
      concurrency: opts.concurrency,
      checkLinks: opts.links,
      checkExternal: opts.external,
      insecureTls: opts.insecure,
      onProgress: log,
    });

    fs.mkdirSync(outDir, { recursive: true });
    const written: string[] = [];
    const html = renderHtml(report);
    if (formats.includes('html')) {
      const f = path.join(outDir, 'report.html');
      fs.writeFileSync(f, html);
      written.push(f);
    }
    if (formats.includes('json')) {
      const f = path.join(outDir, 'report.json');
      fs.writeFileSync(f, toJson(report));
      const schemaSrc = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'schema', 'report.schema.json');
      if (fs.existsSync(schemaSrc)) fs.copyFileSync(schemaSrc, path.join(outDir, 'report.schema.json'));
      written.push(f);
    }
    if (formats.includes('pdf')) {
      const f = path.join(outDir, 'report.pdf');
      const engine = await writePdf(report, html, f);
      written.push(`${f} (${engine === 'chromium' ? 'Chromium' : 'pdfkit fallback'})`);
    }

    process.stdout.write(`\nOverall score: ${report.scores.overall}/100\n`);
    for (const c of CATEGORIES) process.stdout.write(`  ${CATEGORY_LABEL[c].padEnd(24)} ${String(report.scores[c]).padStart(3)}\n`);
    const s = report.summary;
    process.stdout.write(`Findings: ${s.critical} critical, ${s.high} high, ${s.medium} medium, ${s.low} low across ${report.pages.length} pages\n`);
    for (const w of written) process.stdout.write(`Wrote ${w}\n`);

    if (typeof opts.failUnder === 'number' && Number.isFinite(opts.failUnder) && report.scores.overall < opts.failUnder) {
      process.stdout.write(`Score ${report.scores.overall} is below --fail-under ${opts.failUnder}\n`);
      process.exitCode = 1;
    }
  });

program.parseAsync(process.argv).catch((err: unknown) => {
  if (err instanceof UsageError) {
    process.stderr.write(`webdoctor: ${err.message}\n`);
    process.exitCode = 2;
  } else {
    process.stderr.write(`webdoctor: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 3;
  }
});
