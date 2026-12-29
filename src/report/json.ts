import type { Report } from '../types.js';

/**
 * Machine-readable report. It follows schema/report.schema.json; the CLI copies
 * the schema next to report.json, so "$schema" is a relative reference.
 */
export function toJson(report: Report): string {
  return JSON.stringify({ $schema: './report.schema.json', ...report }, null, 2) + '\n';
}
