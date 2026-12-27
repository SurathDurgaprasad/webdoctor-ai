#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runAudit } from './audit.ts';
import { renderHtml } from './report/html.ts';
import { renderPdf } from './report/pdf.ts';
import { aiDiagnosis } from './report/aiSummary.ts';
import { UnsafeTargetError } from './safety.ts';

const HELP = `WebDoctor AI: website quality audit

Usage: webdoctor <url> [options]

  --engine static|browser   static = no browser needed (default); browser = Playwright + axe + Lighthouse
  --max-pages N             pages to crawl on the same site (default 10)
  --out DIR                 output folder (default ./out)
  --pdf                     also write report.pdf
  --allow-private           allow localhost/private IPs (only for sites you own, e.g. the fixture)
  --business NAME           business name shown on the report
  --ai                      rewrite the diagnosis with Claude (needs ANTHROPIC_API_KEY or ant auth login)
  --fail-under SCORE        exit 2 if the score is below SCORE (for CI)
`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    engine: { type: 'string', default: 'static' },
    'max-pages': { type: 'string', default: '10' },
    out: { type: 'string', default: 'out' },
    pdf: { type: 'boolean', default: false },
    'allow-private': { type: 'boolean', default: false },
    business: { type: 'string' },
    'fail-under': { type: 'string' },
    ai: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h' },
  },
});

if (values.help || !positionals[0]) {
  console.log(HELP);
  process.exit(values.help ? 0 : 1);
}

const outDir = resolve(values.out!);
try {
  const result = await runAudit({
    url: positionals[0],
    engine: values.engine === 'browser' ? 'browser' : 'static',
    maxPages: Number(values['max-pages']),
    outDir,
    allowPrivate: values['allow-private'],
  });
  if (values.ai) result.aiSummary = await aiDiagnosis(result, values.business);
  writeFileSync(join(outDir, 'report.json'), JSON.stringify(result, null, 2));
  writeFileSync(join(outDir, 'report.html'), renderHtml(result, { business: values.business }));
  if (values.pdf) await renderPdf(result, join(outDir, 'report.pdf'), { business: values.business });
  const counts = result.findings.reduce<Record<string, number>>((a, f) => ((a[f.severity] = (a[f.severity] ?? 0) + 1), a), {});
  console.log(`Score ${result.score}/100 · ${result.pages.length} page(s) · ${result.findings.length} finding(s) ${JSON.stringify(counts)}`);
  for (const n of result.notes) console.log(`note: ${n}`);
  console.log(`Report: ${join(outDir, 'report.html')}`);
  if (values['fail-under'] && result.score < Number(values['fail-under'])) process.exit(2);
} catch (err) {
  if (err instanceof UnsafeTargetError) {
    console.error(`Refused: ${err.message}`);
    process.exit(3);
  }
  throw err;
}
