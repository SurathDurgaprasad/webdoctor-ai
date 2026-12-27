import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { startFixtureServer, type FixtureServer } from './helpers/fixture-server.js';
import { BROKEN_SITE, ROOT } from './helpers/paths.js';
import { runAudit } from '../src/audit.js';
import { renderHtml } from '../src/report/html.js';
import { toJson } from '../src/report/json.js';
import { writePdf } from '../src/report/pdf.js';
import type { Report } from '../src/types.js';

let server: FixtureServer;
let report: Report;
let tmp: string;

beforeAll(async () => {
  server = await startFixtureServer(BROKEN_SITE, { https: true });
  report = await runAudit(server.origin + '/', { maxPages: 3, timeoutMs: 2000, insecureTls: true, concurrency: 6 });
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'webdoctor-test-'));
});

afterAll(async () => {
  await server?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('JSON report', () => {
  it('validates against schema/report.schema.json', () => {
    const schema = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'report.schema.json'), 'utf8'));
    const ajv = new (Ajv2020 as any)({ allErrors: true, strict: false });
    (addFormats as any)(ajv);
    const validate = ajv.compile(schema);
    const ok = validate(JSON.parse(toJson(report)));
    expect(validate.errors ?? []).toEqual([]);
    expect(ok).toBe(true);
  });

  it('rejects a report with an unknown severity', () => {
    const schema = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'report.schema.json'), 'utf8'));
    const ajv = new (Ajv2020 as any)({ strict: false });
    (addFormats as any)(ajv);
    const bad = JSON.parse(toJson(report));
    bad.findings[0].severity = 'catastrophic';
    expect(ajv.compile(schema)(bad)).toBe(false);
  });
});

describe('HTML report', () => {
  it('shows the target, overall score and every finding title', () => {
    const html = renderHtml(report);
    expect(html).toContain('<!doctype html>');
    expect(html).toContain(report.target);
    expect(html).toContain(`data-score="${report.scores.overall}"`);
    for (const f of report.findings) expect(html).toContain(escape(f.title));
  });

  it('escapes HTML in page-derived values', () => {
    const evil: Report = JSON.parse(JSON.stringify(report));
    evil.findings[0].affected[0].detail = '<script>alert(1)</script>';
    const html = renderHtml(evil);
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('is self-contained (no external stylesheets or scripts)', () => {
    const html = renderHtml(report);
    expect(html).not.toMatch(/<link[^>]+rel="stylesheet"/);
    expect(html).not.toMatch(/<script[^>]+src=/);
  });
});

describe('PDF report', () => {
  it('renders a PDF with Playwright Chromium', async () => {
    const out = path.join(tmp, 'report.pdf');
    const engine = await writePdf(report, renderHtml(report), out);
    expect(engine).toBe('chromium');
    expect(fs.readFileSync(out).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('falls back to pdfkit when Chromium is unavailable', async () => {
    const out = path.join(tmp, 'fallback.pdf');
    const engine = await writePdf(report, renderHtml(report), out, { forceFallback: true });
    expect(engine).toBe('pdfkit');
    expect(fs.readFileSync(out).subarray(0, 5).toString()).toBe('%PDF-');
  });
});

function escape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
