import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { startFixtureServer, type FixtureServer } from './helpers/fixture-server.js';
import { CLEAN_SITE, ROOT } from './helpers/paths.js';

let server: FixtureServer;
let tmp: string;

function runCli(args: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--import', 'tsx', path.join(ROOT, 'src', 'cli.ts'), ...args], {
      cwd: ROOT,
      env: { ...process.env, NO_COLOR: '1' },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

beforeAll(async () => {
  server = await startFixtureServer(CLEAN_SITE, { https: true });
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'webdoctor-cli-'));
});

afterAll(async () => {
  await server?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('CLI', () => {
  it('writes html, pdf and json reports', async () => {
    const out = path.join(tmp, 'report');
    const res = await runCli(['audit', server.origin + '/', '--out', out, '--format', 'html,pdf,json', '--insecure', '--max-pages', '5']);
    expect(res.stderr).toBe('');
    expect(res.code).toBe(0);
    for (const ext of ['html', 'pdf', 'json']) {
      expect(fs.existsSync(path.join(out, `report.${ext}`)), ext).toBe(true);
    }
    expect(res.stdout).toMatch(/Overall score: \d+\/100/);
    const json = JSON.parse(fs.readFileSync(path.join(out, 'report.json'), 'utf8'));
    expect(json.pages.length).toBe(3);
  }, 300000);

  it('rejects an invalid URL with exit code 2', async () => {
    const res = await runCli(['audit', 'not a url', '--out', path.join(tmp, 'x')]);
    expect(res.code).toBe(2);
    expect(res.stderr).toMatch(/valid http\(s\) URL/);
  });

  it('rejects an unknown format with exit code 2', async () => {
    const res = await runCli(['audit', server.origin + '/', '--out', path.join(tmp, 'y'), '--format', 'docx']);
    expect(res.code).toBe(2);
    expect(res.stderr).toMatch(/Unknown format/);
  });

  it('can fail CI when the score is below a threshold', async () => {
    const res = await runCli(['audit', server.origin + '/', '--out', path.join(tmp, 'z'), '--format', 'json', '--insecure', '--fail-under', '101']);
    expect(res.code).toBe(1);
  }, 180000);
});
