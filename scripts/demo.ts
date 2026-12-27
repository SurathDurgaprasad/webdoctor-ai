/**
 * Manual demo: serves a fixture site on localhost, audits it, writes
 * HTML/PDF/JSON reports to output/<site>/ and shuts the server down.
 *   npm run demo              -> broken-site
 *   npm run demo -- clean-site
 */
import fs from 'node:fs';
import path from 'node:path';
import { startFixtureServer } from '../tests/helpers/fixture-server.js';
import { ROOT } from '../tests/helpers/paths.js';
import { runAudit } from '../src/audit.js';
import { renderHtml } from '../src/report/html.js';
import { toJson } from '../src/report/json.js';
import { writePdf } from '../src/report/pdf.js';

const site = process.argv[2] ?? 'broken-site';
const server = await startFixtureServer(path.join(ROOT, 'fixtures', site), { https: true });
try {
  const report = await runAudit(server.origin + '/', { insecureTls: true, timeoutMs: 3000 });
  const out = path.join(ROOT, 'output', site);
  fs.mkdirSync(out, { recursive: true });
  const html = renderHtml(report);
  fs.writeFileSync(path.join(out, 'report.html'), html);
  fs.writeFileSync(path.join(out, 'report.json'), toJson(report));
  const engine = await writePdf(report, html, path.join(out, 'report.pdf'));
  console.log(`${site}: overall ${report.scores.overall}/100, ${report.findings.length} findings, PDF via ${engine}`);
  console.log(`Reports in ${out}`);
} finally {
  await server.close();
}
