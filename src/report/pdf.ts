import { createWriteStream } from 'node:fs';
import { join, dirname } from 'node:path';
import PDFDocument from 'pdfkit';
import { diagnosis, groupIssues, verdict } from './group.ts';
import type { AuditResult, Severity } from '../types.ts';

const COLORS: Record<Severity, string> = { critical: '#a3122f', high: '#c2410c', medium: '#8a6100', low: '#53627a' };
const LABEL: Record<Severity, string> = { critical: 'Critical', high: 'Fix now', medium: 'Fix soon', low: 'Polish' };

/** Printable PDF version of the report (no browser needed). Screenshots are embedded when present. */
export function renderPdf(result: AuditResult, outPath: string, meta: { business?: string } = {}): Promise<void> {
  const issues = groupIssues(result);
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `Website health report: ${meta.business ?? result.target}` } });
  const done = new Promise<void>((res, rej) => {
    const s = createWriteStream(outPath);
    s.on('finish', () => res());
    s.on('error', rej);
    doc.pipe(s);
  });
  const ink = '#16233a', ink2 = '#4a5872';
  doc.fillColor('#0f7b5f').fontSize(12).text('WebDoctor AI', { continued: true }).fillColor(ink2).text(`   ${new Date(result.finishedAt).toDateString()}`);
  doc.moveDown(1.2).fillColor(ink2).fontSize(11).text('Website health report for');
  doc.fillColor(ink).fontSize(26).text(meta.business ?? new URL(result.target).host);
  doc.fillColor(ink2).fontSize(10).text(result.target);
  doc.moveDown(0.8).fillColor(ink).fontSize(40).text(`${result.score}/100`, { continued: true }).fontSize(14).fillColor(COLORS.high).text(`   ${verdict(result.score)}`);
  doc.moveDown(0.6).fillColor(ink).fontSize(12).text(diagnosis(result, issues), { lineGap: 3 });
  doc.moveDown(1);
  for (const i of issues) {
    if (doc.y > 700) doc.addPage();
    doc.fillColor(COLORS[i.severity]).fontSize(10).text(LABEL[i.severity].toUpperCase());
    doc.fillColor(ink).fontSize(14).text(i.title);
    doc.fillColor(ink2).fontSize(9).text(`Pages: ${i.pages.map((p) => new URL(p).pathname).join(', ')}`);
    doc.moveDown(0.3).fillColor(ink).fontSize(10.5).text(`What it costs you: ${i.impact}`, { lineGap: 2 });
    doc.moveDown(0.2).text(`How to fix it: ${i.fix}`, { lineGap: 2 });
    const shot = i.findings.find((f) => f.screenshot)?.screenshot;
    if (shot) {
      try {
        if (doc.y > 560) doc.addPage();
        doc.moveDown(0.3).image(join(dirname(outPath), shot), { fit: [495, 200] });
      } catch { /* screenshot missing: skip */ }
    }
    doc.moveDown(1);
  }
  for (const n of result.notes) doc.fillColor(ink2).fontSize(9).text(n);
  doc.end();
  return done;
}
