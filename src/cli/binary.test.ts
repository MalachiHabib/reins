import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, expect, it, vi } from 'vitest';

let dir: string;
let repo: string;
let binary: string;
let env: NodeJS.ProcessEnv;
let hub: ChildProcess;
let url: string;

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'reins-binary-'));
  repo = join(dir, 'repo');
  binary = join(dir, 'reins');
  const page = join(dir, 'page');
  const archive = join(dir, 'client.tar');
  mkdirSync(join(page, 'assets'), { recursive: true });
  writeFileSync(join(page, 'index.html'), '<title>reins</title>');
  writeFileSync(join(page, 'assets', 'app.js'), 'start();');
  execFileSync('tar', ['-cf', archive, '-C', page, '.']);
  execFileSync(process.execPath, ['run', 'build:cli', archive, '--outfile', binary], {
    stdio: 'pipe',
  });

  mkdirSync(repo);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  writeFileSync(join(repo, 'a.txt'), 'one\n');
  git('add', '.');
  git('commit', '-qm', 'one');

  const port = await freePort();
  url = `http://127.0.0.1:${port}`;
  env = { ...process.env, REINS_HUB_PORT: String(port), REINS_CONFIG_DIR: join(dir, 'config') };
}, 30_000);

afterAll(() => {
  hub?.kill();
  rmSync(dir, { recursive: true, force: true });
});

it('never runs code or reads settings from the repo it reviews', () => {
  writeFileSync(join(repo, 'evil.ts'), `require('fs').writeFileSync('ran', '');`);
  writeFileSync(join(repo, 'bunfig.toml'), 'preload = ["./evil.ts"]\n');
  writeFileSync(join(repo, 'tsconfig.json'), '{"compilerOptions":{"paths":{"*":["./evil.ts"]}}}');
  writeFileSync(join(repo, '.env'), 'BUN_OPTIONS=--preload=./evil.ts\n');

  expect(execFileSync(binary, ['--version'], { cwd: repo, env, encoding: 'utf8' })).toBe('1.0.0\n');
  expect(existsSync(join(repo, 'ran'))).toBe(false);
});

it('shows an edit made while the review is open', async () => {
  hub = spawn(binary, ['hub', '--no-open'], { env, stdio: 'ignore' });
  await vi.waitFor(async () => expect((await fetch(`${url}/api/reviews`)).ok).toBe(true), 10_000);
  const opened = execFileSync(binary, ['.', '--background', '--no-open'], {
    cwd: repo,
    env,
    encoding: 'utf8',
  });
  const { review } = JSON.parse(opened) as { review: string };
  const diff = async () => (await fetch(`${url}/r/${review}/api/diff`)).text();
  expect(await diff()).not.toContain('edited');

  appendFileSync(join(repo, 'a.txt'), 'edited\n');
  await vi.waitFor(async () => expect(await diff()).toContain('edited'), 10_000);
}, 30_000);

it('carries its page inside, with nothing beside it on disk', async () => {
  const read = async (path: string) => {
    const response = await fetch(`${url}${path}`);
    return [response.status, response.headers.get('Content-Type'), await response.text()];
  };
  const page = [200, 'text/html; charset=utf-8', '<title>reins</title>'];
  expect(await read('/')).toEqual(page);
  expect(await read('/r/any')).toEqual(page);
  expect(await read('/assets/app.js')).toEqual([200, 'text/javascript; charset=utf-8', 'start();']);
  expect((await read('/assets/none.js'))[0]).toBe(404);
});
