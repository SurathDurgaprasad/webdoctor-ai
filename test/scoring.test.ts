import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreFindings, impactFor } from '../src/report/impact.ts';
import { candidateWords } from '../src/checks/content.ts';
import type { Finding } from '../src/types.ts';

const f = (rule: string, severity: Finding['severity']): Finding => ({ rule, severity, category: 'links', pageUrl: 'https://x.test/', detail: 'd' });

test('clean site scores 100; more severe findings cost more', () => {
  assert.equal(scoreFindings([]), 100);
  const high = scoreFindings([f('a', 'high')]);
  const low = scoreFindings([f('a', 'low')]);
  assert.ok(high < low && low < 100);
});

test('a repeated rule is capped at 3x its weight', () => {
  const many = Array.from({ length: 200 }, () => f('a', 'high'));
  assert.equal(scoreFindings(many), scoreFindings(Array.from({ length: 8 }, () => f('a', 'high'))));
  assert.ok(scoreFindings(many) > 75);
});

test('unknown axe rules still get a plain-language impact', () => {
  const i = impactFor({ ...f('axe:some-new-rule', 'medium'), detail: 'Some rule (2 elements)' });
  assert.match(i.title, /^Accessibility: Some rule$/);
});

test('spelling candidates skip capitalised words, emails and paths', () => {
  assert.deepEqual(candidateWords('Hyderabad has delicous food. Mail sales@acme.in or see /menu/items now'), ['has', 'delicous', 'food', 'see', 'now']);
});
