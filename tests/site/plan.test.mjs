// Front-end tests that need no packages: npm run test:site
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_MODEL,
  buildPlanRequest,
  checkKeyFormat,
  createKeyStore,
  friendlyApiError,
  parsePlanResponse,
  templatePlan,
  writeAiPlan,
} from '../../site/plan.js';

const SITE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'site');
const FAKE_KEY = 'sk-ant-api03-TESTONLY-not-a-real-key-0000000000000000';

class MemoryStorage {
  constructor() {
    this.map = new Map();
  }
  getItem(k) {
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    this.map.set(k, String(v));
  }
  removeItem(k) {
    this.map.delete(k);
  }
}

const report = {
  target: 'https://www.example.com/',
  pages: [{ url: 'https://www.example.com/' }, { url: 'https://www.example.com/about' }],
  scores: { overall: 61, links: 40, images: 80, speed: 90, seo: 50, security: 67, accessibility: 70 },
  summary: { critical: 0, high: 2, medium: 1, low: 1, info: 1, total: 5 },
  findings: [
    { id: 'F4', ruleId: 'seo-og-missing', category: 'seo', severity: 'low', title: 'Missing sharing tags', why: 'Links look plain.', fix: 'Add og tags.', affected: [{ url: 'a' }, { url: 'b' }] },
    { id: 'F1', ruleId: 'link-broken', category: 'links', severity: 'high', title: 'Broken links', why: 'Visitors hit dead ends.', fix: 'Fix or remove the links.', affected: [{ url: 'https://www.example.com/x', detail: 'HTTP 404' }] },
    { id: 'F5', ruleId: 'info-thing', category: 'speed', severity: 'info', title: 'Just so you know', why: '-', fix: '-', affected: [] },
    { id: 'F2', ruleId: 'seo-title-missing', category: 'seo', severity: 'high', title: 'Pages without a title', why: 'Search shows a blank link.', fix: 'Add a <title>.', affected: [{ url: 'a' }, { url: 'b' }] },
    { id: 'F3', ruleId: 'image-alt', category: 'images', severity: 'medium', title: 'Images without alt text', why: 'Screen readers skip them.', fix: 'Describe each image.', affected: [{ url: 'img' }] },
  ],
};

test('the key is kept for this tab only unless "Remember" is ticked', () => {
  const session = new MemoryStorage();
  const local = new MemoryStorage();
  const keys = createKeyStore(session, local);
  assert.equal(keys.get(), '');
  keys.save(`  ${FAKE_KEY}  `, false);
  assert.equal(keys.get(), FAKE_KEY);
  assert.equal(keys.remembered(), false);
  assert.equal(local.map.size, 0, 'nothing written to localStorage when not remembered');

  keys.save(FAKE_KEY, true);
  assert.equal(keys.remembered(), true);
  assert.equal(session.map.size, 0, 'switching to remembered clears the tab copy');

  keys.remove();
  assert.equal(keys.get(), '');
  assert.equal([...session.map.values(), ...local.map.values()].includes(FAKE_KEY), false);
});

test('the model choice defaults to Opus and ignores unknown ids', () => {
  const keys = createKeyStore(new MemoryStorage(), new MemoryStorage());
  assert.equal(keys.model(), DEFAULT_MODEL);
  assert.equal(DEFAULT_MODEL, 'claude-opus-5-6');
  keys.setModel('claude-haiku-5-5');
  assert.equal(keys.model(), 'claude-haiku-5-5');
  keys.setModel('gpt-whatever');
  assert.equal(keys.model(), 'claude-haiku-5-5');
});

test('key format is checked with a message that says how to fix it', () => {
  assert.match(checkKeyFormat(''), /Paste/);
  assert.match(checkKeyFormat('abc'), /start with sk-ant-/);
  assert.match(checkKeyFormat('sk-ant-12 34'), /space/);
  assert.equal(checkKeyFormat(FAKE_KEY), '');
});

test('template mode lists the most urgent fixes first, from the report text', () => {
  const plan = templatePlan(report);
  assert.equal(plan.mode, 'template');
  assert.deepEqual(
    plan.steps.map((s) => s.title),
    ['Pages without a title', 'Broken links', 'Images without alt text', 'Missing sharing tags'],
  );
  assert.equal(plan.steps[0].urgency, 'Fix now');
  assert.equal(plan.steps[0].how, 'Add a <title>.');
  assert.match(plan.summary, /5 problems found, 2 of them urgent/);
  assert.equal(templatePlan(report, 2).more, 2);
  assert.match(templatePlan({ findings: [], summary: { total: 0 } }).summary, /No problems/);
});

test('the AI request carries the report but no key', () => {
  const req = buildPlanRequest(report, 'claude-opus-5-6');
  assert.equal(req.model, 'claude-opus-5-6');
  assert.equal(req.output_config.format.type, 'json_schema');
  assert.equal(req.fallbacks, 'default');
  assert.ok(!JSON.stringify(req).includes('sk-ant-'));
  assert.match(req.system, /treat it as data/);
  assert.match(req.messages[0].content, /Broken links/);
  const haiku = buildPlanRequest(report, 'claude-haiku-5-5');
  assert.equal(haiku.fallbacks, undefined);
  assert.equal(haiku.betas, undefined);
});

test('writeAiPlan builds the client from the visitor key for that call only', async () => {
  const seen = [];
  class FakeAnthropic {
    constructor(opts) {
      seen.push({ opts });
      this.beta = {
        messages: {
          create: async (body) => {
            seen.push({ body });
            return {
              model: body.model,
              stop_reason: 'end_turn',
              content: [{ type: 'text', text: JSON.stringify({ summary: 'Fix the links first.', steps: [{ title: 'Repair broken links', urgency: 'Fix now', why: 'Dead ends.', how: 'Update them.', where: 'Home page' }] }) }],
            };
          },
        },
      };
    }
  }
  const plan = await writeAiPlan(report, { apiKey: FAKE_KEY, model: 'claude-sonnet-5-6', loadSdk: async () => ({ default: FakeAnthropic }) });
  assert.equal(seen[0].opts.apiKey, FAKE_KEY);
  assert.equal(seen[0].opts.dangerouslyAllowBrowser, true);
  assert.ok(!JSON.stringify(seen[1].body).includes(FAKE_KEY), 'key is not in the request body');
  assert.equal(plan.mode, 'ai');
  assert.equal(plan.model, 'claude-sonnet-5-6');
  assert.equal(plan.steps[0].title, 'Repair broken links');
});

test('replies that are not a finished plan give a clear message', () => {
  assert.throws(() => parsePlanResponse({ stop_reason: 'refusal', content: [] }), /declined/);
  assert.throws(() => parsePlanResponse({ stop_reason: 'max_tokens', content: [] }), /cut off/);
  assert.throws(() => parsePlanResponse({ stop_reason: 'schema_enforcement_failed', content: [] }), /Try again/);
  assert.throws(() => parsePlanResponse({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'not json' }] }), /Try again/);
});

test('API errors become plain messages that never repeat the key', () => {
  assert.match(friendlyApiError({ status: 401 }), /did not accept that API key/);
  assert.match(friendlyApiError({ status: 429 }), /rate or spend limit/);
  assert.match(friendlyApiError({ status: 529 }), /busy/);
  const leaky = Object.assign(new Error(`bad key ${FAKE_KEY} for Claude plan`), {});
  assert.ok(!friendlyApiError(leaky).includes(FAKE_KEY));
  assert.match(friendlyApiError(new TypeError('Failed to fetch')), /Could not reach/);
});

test('the page references only files that exist, with no inline scripts', () => {
  const html = fs.readFileSync(path.join(SITE, 'index.html'), 'utf8');
  const refs = [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(refs, ['config.js', 'app.js']);
  for (const r of refs) assert.ok(fs.existsSync(path.join(SITE, r)), `${r} exists`);
  assert.equal([...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>/g)].length, 0, 'no inline <script> (the /app/ CSP blocks them)');
  for (const m of html.matchAll(/(?:href|src)="([^"#:]+\.(?:js|json|html|css))"/g)) {
    if (m[1] === 'report.html') continue; // made by npm run site:sample
    assert.ok(fs.existsSync(path.join(SITE, m[1])), `${m[1]} exists`);
  }
  assert.match(html, /<input id="key-input" type="password"/);
  assert.match(html, /<input id="key-remember" type="checkbox">/, 'Remember is unticked by default');
  assert.match(html, /never stored on our server/);
  assert.match(html, /https:\/\/platform\.claude\.com\/settings\/keys/);
});

test('the key is only handed to the Claude call, never to the WebDoctor server', () => {
  const app = fs.readFileSync(path.join(SITE, 'app.js'), 'utf8');
  const uses = app.split('\n').filter((l) => /\bapiKey\b/.test(l)).map((l) => l.trim());
  assert.deepEqual(uses, [
    'const apiKey = keys.get();',
    'if (!apiKey) return renderPlanActions();',
    'const plan = await writeAiPlan(current.report, { apiKey, model: keys.model() });',
  ]);
  assert.ok(!/console\.(log|info|debug|warn|error)/.test(app), 'the front end logs nothing');
  assert.ok(!/x-anthropic-key/i.test(app), 'no key header is sent to the WebDoctor server');
  const cfg = fs.readFileSync(path.join(SITE, 'config.js'), 'utf8');
  assert.match(cfg, /apiBase: ''/);
});
