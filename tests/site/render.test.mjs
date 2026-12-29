// Checks render.yaml (the Render Blueprint for the free server) without any
// YAML package: the free Docker plan, a Dockerfile that exists, a health path
// the server really answers, the server-key switch off, and no secrets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const yaml = fs.readFileSync(path.join(root, 'render.yaml'), 'utf8');
const field = (key) => yaml.match(new RegExp(`^\\s*-?\\s*${key}:\\s*(\\S+)`, 'm'))?.[1];

test('render.yaml is one free Docker web service', () => {
  assert.equal(field('type'), 'web');
  assert.equal(field('runtime'), 'docker');
  assert.equal(field('plan'), 'free');
  assert.equal(field('autoDeployTrigger'), 'commit');
  assert.equal((yaml.match(/^\s*- type:/gm) ?? []).length, 1);
});

test('render.yaml builds the Node-only Dockerfile, which listens on $PORT as a non-root user', () => {
  assert.equal(field('dockerfilePath'), './Dockerfile');
  const docker = fs.readFileSync(path.join(root, 'Dockerfile'), 'utf8');
  assert.match(docker, /PORT=\$\{PORT:-7860\}/);
  assert.match(docker, /^USER node$/m);
});

test('render.yaml health check is a route the server answers', () => {
  const health = field('healthCheckPath');
  assert.equal(health, '/healthz');
  const server = fs.readFileSync(path.join(root, 'src', 'server.ts'), 'utf8');
  assert.ok(server.includes(`url.pathname === '${health}'`));
});

test('render.yaml turns the server key off and holds no secrets', () => {
  assert.match(yaml, /- key: USE_SERVER_KEY\s*\n\s*value: "0"/);
  assert.doesNotMatch(yaml, /ANTHROPIC_API_KEY|sk-ant-|sync:\s*false/);
});
