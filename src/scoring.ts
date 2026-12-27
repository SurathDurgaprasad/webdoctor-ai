import { CATEGORIES, type Category, type Finding, type Scores, type Severity } from './types.js';

/** Base penalty (points off 100) for one finding of each severity. */
export const SEVERITY_PENALTY: Record<Severity, number> = {
  critical: 30,
  high: 15,
  medium: 7,
  low: 3,
  info: 0,
};

/**
 * A finding that affects many URLs costs more, with diminishing returns:
 * 1 URL = 1x, 2 = 1.25x, 5 = ~1.6x, 10 = ~1.8x, capped at 2x.
 */
function spreadMultiplier(count: number): number {
  return Math.min(2, 1 + Math.log10(Math.max(1, count)) * 0.8);
}

export function scoreCategory(findings: Finding[], category: Category): number {
  let penalty = 0;
  for (const f of findings) {
    if (f.category !== category) continue;
    penalty += SEVERITY_PENALTY[f.severity] * spreadMultiplier(f.affected.length);
  }
  return Math.max(0, Math.min(100, Math.round(100 - penalty)));
}

export function scoreReport(findings: Finding[]): Scores {
  const per = Object.fromEntries(CATEGORIES.map((c) => [c, scoreCategory(findings, c)])) as Record<Category, number>;
  const overall = Math.round(CATEGORIES.reduce((sum, c) => sum + per[c], 0) / CATEGORIES.length);
  return { overall, ...per };
}
