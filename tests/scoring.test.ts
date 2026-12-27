import { describe, it, expect } from 'vitest';
import { scoreCategory, scoreReport } from '../src/scoring.js';
import type { Finding } from '../src/types.js';

function f(category: Finding['category'], severity: Finding['severity'], urls = 1): Finding {
  return {
    id: `${category}-${severity}-${urls}`,
    ruleId: `${category}-test`,
    category,
    severity,
    title: 't',
    why: 'w',
    fix: 'x',
    affected: Array.from({ length: urls }, (_, i) => ({ url: `https://example.com/${i}` })),
  };
}

describe('scoring', () => {
  it('gives 100 when a category has no findings', () => {
    expect(scoreCategory([], 'seo')).toBe(100);
  });

  it('penalises more severe findings more', () => {
    const high = scoreCategory([f('seo', 'high')], 'seo');
    const low = scoreCategory([f('seo', 'low')], 'seo');
    expect(high).toBeLessThan(low);
    expect(low).toBeLessThan(100);
  });

  it('ignores info findings', () => {
    expect(scoreCategory([f('seo', 'info')], 'seo')).toBe(100);
  });

  it('penalises a finding on many pages more than on one page', () => {
    expect(scoreCategory([f('seo', 'medium', 10)], 'seo')).toBeLessThan(scoreCategory([f('seo', 'medium', 1)], 'seo'));
  });

  it('never goes below 0', () => {
    const many = Array.from({ length: 20 }, () => f('security', 'critical', 5));
    expect(scoreCategory(many, 'security')).toBe(0);
  });

  it('only counts findings of the requested category', () => {
    expect(scoreCategory([f('seo', 'critical')], 'links')).toBe(100);
  });

  it('computes an overall score as the rounded mean of the six categories', () => {
    const scores = scoreReport([f('seo', 'critical')]);
    const cats = [scores.links, scores.images, scores.speed, scores.seo, scores.security, scores.accessibility];
    expect(scores.overall).toBe(Math.round(cats.reduce((a, b) => a + b, 0) / 6));
  });
});
