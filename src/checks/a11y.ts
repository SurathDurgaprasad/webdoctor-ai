import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { JSDOM, VirtualConsole } from 'jsdom';
import type { FetchedPage, Finding, Severity } from '../types.ts';

const require = createRequire(import.meta.url);
const AXE_SOURCE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

/** Rules that need real layout/rendering and only run in the browser engine. */
export const LAYOUT_RULES = ['color-contrast', 'color-contrast-enhanced', 'target-size', 'scrollable-region-focusable', 'link-in-text-block'];

export function axeSeverity(impact: string | null | undefined): Severity {
  if (impact === 'critical' || impact === 'serious') return 'high';
  if (impact === 'moderate') return 'medium';
  return 'low';
}

interface AxeNode { html: string; target: string[]; failureSummary?: string }
interface AxeViolation { id: string; impact?: string; help: string; helpUrl: string; nodes: AxeNode[] }

export function axeToFindings(pageUrl: string, violations: AxeViolation[]): Finding[] {
  return violations.map((v) => ({
    rule: `axe:${v.id}`,
    category: 'accessibility' as const,
    severity: axeSeverity(v.impact),
    pageUrl,
    detail: `${v.help} (${v.nodes.length} element${v.nodes.length === 1 ? '' : 's'})`,
    target: v.nodes[0]?.target.join(' '),
    evidence: v.nodes.slice(0, 3).map((n) => n.html.slice(0, 160)).join('\n'),
  }));
}

/**
 * Runs axe-core against the page DOM inside jsdom. Page scripts are NOT
 * executed (runScripts: 'outside-only'), so third-party code never runs in our
 * process; only axe itself is evaluated.
 */
export async function staticA11y(page: FetchedPage): Promise<Finding[]> {
  const dom = new JSDOM(page.html, { url: page.url, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
  const win = dom.window as unknown as { eval: (s: string) => void; axe: { run: (ctx: unknown, opts: unknown) => Promise<{ violations: AxeViolation[] }> }; document: Document };
  win.eval(AXE_SOURCE);
  const rules = Object.fromEntries(LAYOUT_RULES.map((r) => [r, { enabled: false }]));
  const res = await win.axe.run(win.document, { rules, resultTypes: ['violations'] });
  dom.window.close();
  return axeToFindings(page.url, res.violations);
}
