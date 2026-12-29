import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import { startHub } from '@/server/hub';
import type { DiffResponse } from '@/types/diff';
import type { ReviewSummary } from '@/types/reviews';

const gitEnv = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
);

let dir: string;
let repo: string;
let server: Server;
let hub: string;
let env: NodeJS.ProcessEnv;

const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: repo, env: gitEnv, encoding: 'utf8' });
const write = (path: string, text: string) => writeFileSync(join(repo, path), text);

const start = (args: string[], { cwd = repo, input = '', hubPort = env.REINS_HUB_PORT } = {}) => {
  const child = spawn(process.execPath, [resolve('src/cli/index.ts'), ...args], {
    cwd,
    env: { ...env, REINS_HUB_PORT: hubPort },
  });
  const output = { stdout: '', stderr: '' };
  child.stdout.on('data', (text) => (output.stdout += String(text)));
  child.stderr.on('data', (text) => (output.stderr += String(text)));
  child.stdin.end(input);
  const status = new Promise<number | null>((done) => child.on('close', done));
  return { child, output, done: status.then((code) => ({ status: code, ...output })) };
};
const reins = (args: string[], options?: Parameters<typeof start>[1]) => start(args, options).done;

const waitsForCtrlC = async (output: { stdout: string }) => {
  await vi.waitFor(() => expect(output.stdout).toContain('Press Ctrl+C'), 10_000);
  await new Promise((attached) => setTimeout(attached, 200));
};

const json = async <T>(path: string) => (await (await fetch(`${hub}${path}`)).json()) as T;
const launch = async (args: string[], options?: Parameters<typeof start>[1]) => {
  const { status, stdout, stderr } = await reins([...args, '--background'], options);
  expect({ status, stderr }).toEqual({ status: 0, stderr: '' });
  const { review, url } = JSON.parse(stdout.trim().split('\n').at(-1) ?? '') as {
    review: string;
    url: string;
  };
  expect(url).toBe(`${hub}/r/${review}`);
  return { review, stdout, diff: await json<DiffResponse>(`/r/${review}/api/diff`) };
};
const changes = ({ files }: DiffResponse) =>
  files.map(({ path, status, additions, deletions }) => [path, status, additions, deletions]);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'reins-cli-'));
  repo = join(dir, 'repo');
  mkdirSync(join(repo, 'nested'), { recursive: true });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  git('config', 'commit.gpgsign', 'false');
  write('a.txt', 'one\ntwo\nthree\nfour\nfive\nsix\n');
  write('gone.txt', 'gone\n');
  git('add', '.');
  git('commit', '-qm', 'one');
  git('branch', 'base');
  write('a.txt', 'one\ntwo\nthree\nFOUR\nfive\nsix\n');
  git('rm', '-q', 'gone.txt');
  git('add', '.');
  git('commit', '-qm', 'two');
  git('checkout', '-q', '-b', 'side', 'base');
  write('side.txt', 'side\n');
  git('add', '.');
  git('commit', '-qm', 'side');
  git('checkout', '-q', 'main');

  vi.stubEnv('REINS_CONFIG_DIR', join(dir, 'config'));
  server = await startHub(0, '127.0.0.1', 0);
  const { port } = server.address() as AddressInfo;
  hub = `http://127.0.0.1:${port}`;
  env = { ...gitEnv, REINS_HUB_PORT: String(port), REINS_CONFIG_DIR: join(dir, 'config') };
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((closed) => server.close(closed));
  rmSync(dir, { recursive: true, force: true });
});

it('compares a commit with its parent, or with another commit', async () => {
  const twoChanges = [
    ['a.txt', 'modified', 1, 1],
    ['gone.txt', 'deleted', 0, 1],
  ];
  expect(changes((await launch(['HEAD'])).diff)).toEqual(twoChanges);
  expect(changes((await launch(['main', 'side'])).diff)).toEqual([
    ...twoChanges,
    ['side.txt', 'deleted', 0, 1],
  ]);
  expect(changes((await launch(['main', 'side', '--merge-base'])).diff)).toEqual(twoChanges);
});

it('takes the title, description, view, context lines, comments and diagrams of a review', async () => {
  const comment = { type: 'thread', filePath: 'a.txt', position: { side: 'new', line: 4 } };
  write('plan.md', '# Plan\n');
  const { review, diff } = await launch([
    'HEAD',
    '--title',
    'My title',
    '--description',
    'What it does',
    '--view',
    'file',
    '--context',
    '0',
    '--comment',
    JSON.stringify({ ...comment, body: 'Why FOUR?' }),
    '--widget',
    '{"type":"mermaid","title":"Flow","source":"graph TD; A-->B"}',
    '--widget-file',
    'plan.md',
  ]);
  rmSync(join(repo, 'plan.md'));

  expect(diff.files[0]?.chunks[0]?.lines.map(({ content }) => content)).toEqual(['four', 'FOUR']);
  expect(diff.view).toBe('file');
  expect(diff.widgets?.map(({ type, title }) => [type, title])).toEqual([
    ['mermaid', 'Flow'],
    ['markdown', 'Plan'],
  ]);
  const open = await json<ReviewSummary[]>('/api/reviews');
  expect(open.find(({ id }) => id === review)).toMatchObject({
    title: 'My title',
    description: 'What it does',
    threads: 1,
  });
  expect((await reins(['comment', 'get', '--review', review])).stdout).toContain('Why FOUR?');
});

it('reviews a piped diff', async () => {
  const { diff } = await launch([], { input: git('diff', 'base', 'main') });
  expect(changes(diff)).toEqual([
    ['a.txt', 'modified', 1, 1],
    ['gone.txt', 'deleted', 0, 1],
  ]);
});

it('adds untracked files only when asked, and says how to undo it', async () => {
  write('new.txt', 'new\n');
  expect(changes((await launch(['.'])).diff)).toEqual([]);

  const { diff, stdout } = await launch(['.', '--include-untracked']);
  expect(changes(diff)).toEqual([['new.txt', 'added', 1, 0]]);
  expect(stdout).toContain(
    '✅ Files added with --intent-to-add\n   💡 To undo this, run `git reset -- new.txt`\n',
  );
  git('reset', '-q');
});

it.for([
  ['', 'y'],
  ['n', 'n'],
] as const)('asks about untracked files, and takes "%s" for %s', async ([answer, meaning]) => {
  write('new.txt', 'new\n');
  const { child, output, done } = start(['.', '--no-open'], { input: `${answer}\n` });
  await waitsForCtrlC(output);
  child.kill('SIGINT');
  await done;

  expect(output.stdout).toContain('📝 Found 1 untracked file(s):\n    - new.txt\n');
  expect(output.stdout).toContain(
    'Would you like to include these untracked files in the diff review? (Y/n): ',
  );
  expect(output.stdout.includes('✅ Files added with --intent-to-add')).toBe(meaning === 'y');
  expect(output.stdout.includes('i Untracked files will not be shown in diff')).toBe(
    meaning === 'n',
  );
  git('reset', '-q');
  rmSync(join(repo, 'new.txt'));
});

it('stays in the terminal until Ctrl+C, then closes the review and prints its comments', async () => {
  const comment = {
    type: 'thread',
    filePath: 'a.txt',
    position: { side: 'new', line: 4 },
    body: 'Left open',
  };
  const { child, output, done } = start(
    ['HEAD', '--no-open', '--keep-alive', '--clean', '--comment', JSON.stringify(comment)],
    { cwd: join(repo, 'nested') },
  );
  await waitsForCtrlC(output);
  const [url = '', id = ''] = /http:\S+\/r\/(\w+)/.exec(output.stdout) ?? [];
  expect(output.stdout).toBe(
    `\n🚀 Review open on ${url}\n📋 Reviewing: HEAD\n🔒 It stays open after you close its page\n` +
      '🧹 Starting with a clean slate: its saved comments are cleared\n\n' +
      'Press Ctrl+C to close the review\n',
  );
  const isOpen = async () =>
    (await json<ReviewSummary[]>('/api/reviews')).some((review) => review.id === id);
  expect(await isOpen()).toBe(true);

  child.kill('SIGINT');
  expect(await done).toMatchObject({ status: 0, stderr: '' });
  expect(output.stdout).toContain('Left open');
  expect(await isOpen()).toBe(false);
});

it('drops the saved comments with --clean', async () => {
  const comment = {
    type: 'thread',
    filePath: 'side.txt',
    position: { side: 'new', line: 1 },
    body: 'From last time',
  };
  const saved = async (...args: string[]) => {
    const { review } = await launch(['side', ...args]);
    const { stdout } = await reins(['comment', 'get', '--review', review]);
    await reins(['stop', '--review', review]);
    return stdout.includes('From last time');
  };
  expect(await saved('--comment', JSON.stringify(comment))).toBe(true);
  expect(await saved()).toBe(true);
  expect(await saved('--clean')).toBe(false);
});

it('closes the review with its page, unless told to keep it', async () => {
  const leavePage = async (...args: string[]) => {
    const terminal = start(['HEAD', '--no-open', ...args]);
    await waitsForCtrlC(terminal.output);
    const id = /\/r\/(\w+)/.exec(terminal.output.stdout)?.[1];
    await json(`/api/state?page=mine&review=${id}`);
    await fetch(`${hub}/api/pages/mine/leave`, { method: 'POST' });
    await new Promise((passed) => setTimeout(passed, 200));
    const isOpen = (await json<ReviewSummary[]>('/api/reviews')).some((each) => each.id === id);
    return { ...terminal, isOpen };
  };
  const closing = await leavePage();
  expect(closing.isOpen).toBe(false);
  expect(await closing.done).toMatchObject({ status: 0 });

  const kept = await leavePage('--keep-alive');
  expect(kept.isOpen).toBe(true);
  kept.child.kill('SIGINT');
  await kept.done;
});

it('keeps the browser closed when nothing changed', async () => {
  const { child, output, done } = start(['staged', 'HEAD']);
  await waitsForCtrlC(output);
  child.kill('SIGINT');
  await done;
  expect(output.stdout).toContain('No differences found, so the browser stays closed.');
});

it.for([
  [['HEAD', 'HEAD'], 'Cannot compare HEAD with itself'],
  [['nosuch', '--background'], 'Invalid or non-existent commit: nosuch'],
  [
    ['working', 'working'],
    'Special arguments (working, staged, .) are only allowed as target, not base. Got base: working',
  ],
  [
    ['working', '--merge-base'],
    '--merge-base requires a commit-ish base, but resolved base was "staged"',
  ],
] as const)('%j is refused with its reason', async ([args, reason]) => {
  expect(await reins([...args])).toEqual({ status: 1, stdout: '', stderr: `Error: ${reason}\n` });
});

it('closes a review by id, and says which are open for one it does not know', async () => {
  const { review } = await launch(['HEAD']);
  expect(await reins(['stop', '--review', review])).toEqual({
    status: 0,
    stdout: `Closed review ${review}.\n`,
    stderr: '',
  });
  const again = await reins(['stop', '--review', review, '--json']);
  expect(again.status).toBe(1);
  expect(JSON.parse(again.stderr)).toEqual({
    success: false,
    error: expect.stringContaining(`No open review "${review}".`) as string,
  });
});

it('attaches diagrams to a running review', async () => {
  const { review } = await launch(['HEAD']);
  write('flow.mmd', 'graph TD; A-->B\n');
  const attached = await reins(['widget', 'attach', 'flow.mmd', '--review', review]);
  expect(JSON.parse(attached.stdout)).toEqual({
    success: true,
    attached: [expect.stringMatching(/repo\/flow\.mmd$/) as string],
  });
  const { widgets } = await json<DiffResponse>(`/r/${review}/api/diff`);
  expect(widgets).toMatchObject([{ type: 'mermaid', source: 'graph TD; A-->B\n' }]);
  rmSync(join(repo, 'flow.mmd'));

  expect(await reins(['widget', 'attach', 'none.mmd', '--review', review])).toMatchObject({
    status: 1,
    stderr: expect.stringContaining('none.mmd: file not found') as string,
  });
});

it('checks diagram files, and says what is wrong as text or JSON', async () => {
  write('good.mmd', 'graph TD; A-->B\n');
  expect(await reins(['widget', 'check', 'good.mmd'])).toEqual({
    status: 0,
    stdout: 'OK: 1 widget file(s) valid\n',
    stderr: '',
  });
  rmSync(join(repo, 'good.mmd'));

  const reason = 'none.mmd: file not found';
  expect(await reins(['widget', 'check', 'none.mmd'])).toMatchObject({
    status: 1,
    stderr: `${reason}\n`,
  });
  expect(await reins(['widget', 'check', 'none.mmd', '--json'])).toMatchObject({
    status: 1,
    stderr: `${JSON.stringify({ success: false, error: reason })}\n`,
  });
});

it('deletes saved reviews only when told to', async () => {
  const asked = await reins(['clean']);
  expect(asked.status).toBe(1);
  expect(asked.stdout).toMatch(
    /^Saved reviews:\n {2}\S+\.git: \d+ reviews?, \d+ code snapshots?\n/,
  );
  expect(asked.stdout).toContain('Every open review closes too. Your settings and your code stay.');
  expect(asked.stderr).toBe(
    'Error: Nothing was deleted. Run it in a terminal, or add --yes to skip the question.\n',
  );
});

it('starts the hub when needed, then deletes everything and stops it', async () => {
  const probe = await startHub(0, '127.0.0.1');
  const { port } = probe.address() as AddressInfo;
  await new Promise((closed) => probe.close(closed));
  const elsewhere = { hubPort: String(port) };
  const url = `http://127.0.0.1:${port}`;

  expect((await reins(['hub', '--stop'], elsewhere)).stdout).toBe('reins is not running.\n');
  expect(await reins(['comment', 'get', '--review', 'x'], elsewhere)).toMatchObject({
    status: 1,
    stderr: `Error: Cannot connect to reins on ${url}. Is it running?\n`,
  });

  const { output, done } = start(['hub', '--no-open'], elsewhere);
  await vi.waitFor(() => expect(output.stdout).toBe(`reins is running on ${url}\n`), 10_000);
  expect((await reins(['hub', '--ensure'], elsewhere)).stdout).toBe(`${url}\n`);
  expect((await reins(['hub', '--no-open'], elsewhere)).stdout).toBe(
    `reins is already running on ${url}\n`,
  );

  const cleaned = await reins(['clean', '--yes'], elsewhere);
  expect(cleaned.stdout).toContain('Done. Every review is closed and its comments are gone.');
  expect((await done).status).toBe(0);
  expect((await reins(['clean', '--yes'], elsewhere)).stdout).toContain('No saved reviews found.');
}, 20_000);
