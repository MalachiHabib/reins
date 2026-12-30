import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { findReview, openReview } from '@/review/openReviews';
import type { PageState, ReviewOptions, ReviewSummary } from '@/types/reviews';
import type { DiffResponse } from '@/types/diff';
import { DiffMode } from '@/types/watch';
import { createDiffSelection } from '@/utils/diffSelection';

import { startHub } from '@/server/hub';

describe('one server for every review', () => {
  let dir: string;
  let server: Server;
  let base: string;
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  );

  const makeRepo = (name: string): string => {
    const repo = join(dir, name);
    const git = (...args: string[]) =>
      execFileSync('git', args, { cwd: repo, env, stdio: 'pipe', encoding: 'utf8' });
    execFileSync('git', ['init', '-q', '-b', 'main', repo], { env });
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'Test');
    writeFileSync(join(repo, 'a.txt'), 'one\n');
    git('add', '.');
    git('commit', '-qm', 'one');
    writeFileSync(join(repo, 'a.txt'), `${name}\n`);
    return repo;
  };
  const optionsFor = (repoPath: string): ReviewOptions => ({
    repoPath,
    selection: createDiffSelection('HEAD', '.'),
    diffMode: DiffMode.DOT,
  });
  const json = (body: unknown, method = 'POST') => ({
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const list = async () => (await (await fetch(`${base}/api/reviews`)).json()) as ReviewSummary[];
  const comment = (id: string, body: string) =>
    fetch(
      `${base}/r/${id}/api/comments`,
      json({ type: 'thread', filePath: 'a.txt', position: { side: 'new', line: 1 }, body }),
    );

  const poll = async (page: string, review = '') =>
    (await (await fetch(`${base}/api/state?page=${page}&review=${review}`)).json()) as PageState;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'reins-hub-'));
    vi.stubEnv('REINS_CONFIG_DIR', join(dir, 'config'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    server = await startHub(0, '127.0.0.1', 50);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  it('takes no changes from a page on another site', async () => {
    const options = json({ client: {} }, 'PUT');
    const headers = { ...options.headers, Origin: 'https://evil.example' };
    const response = await fetch(`${base}/api/user-settings`, { ...options, headers });
    expect(response.status).toBe(403);
  });

  it('keeps the diffs and comments of two repos apart', async () => {
    const [one, two] = [makeRepo('one'), makeRepo('two')];
    const first = await openReview(optionsFor(one));
    const second = await openReview(optionsFor(two));
    await comment(first.id, 'only here');

    const reviews = await list();
    expect(reviews.map(({ repoName, commentCount: threads }) => [repoName, threads])).toEqual([
      ['one', 1],
      ['two', 0],
    ]);
    expect(reviews[0]?.hue).not.toBe(reviews[1]?.hue);
    const blob = await fetch(`${base}/r/${second.id}/api/blob/a.txt?ref=working`);
    expect(await blob.text()).toBe('two\n');
  });

  it.each([
    ['HEAD', 'one\n'],
    ['staged', 'in two\n'],
  ])("reads a file at %s from the review's own repo", async (ref, text) => {
    const two = makeRepo('two');
    writeFileSync(join(two, 'only-two.txt'), 'in two\n');
    execFileSync('git', ['add', 'only-two.txt'], { cwd: two, env });
    const { id } = await openReview(optionsFor(two));

    const file = ref === 'HEAD' ? 'a.txt' : 'only-two.txt';
    const blob = await fetch(`${base}/r/${id}/api/blob/${file}?ref=${ref}`);

    expect(await blob.text()).toBe(text);
  });

  it('tells two reviews apart by their agent', async () => {
    const first = await openReview(optionsFor(makeRepo('one')));
    await openReview(optionsFor(makeRepo('two')));

    findReview(first.id).recordAgentListening();

    expect((await list()).map(({ agent }) => agent)).toEqual(['listening', 'away']);
  });

  it('replaces a review opened again, with the same id and its comments', async () => {
    const options = optionsFor(makeRepo('one'));
    const first = await openReview(options);
    await comment(first.id, 'still here');

    const again = await openReview(options);

    expect(again.id).toBe(first.id);
    expect((await list()).map(({ commentCount: threads }) => threads)).toEqual([1]);
  });

  it('keeps attached widgets on a relaunch, still live, until replaced or cleaned', async () => {
    const options = optionsFor(makeRepo('one'));
    const file = join(dir, 'flow.mmd');
    writeFileSync(file, 'flowchart LR\n  A-->B');
    const inline = { type: 'mermaid', source: 'flowchart LR\n  X-->Y' };
    const widgets = async (id: string) => {
      const diff = (await (await fetch(`${base}/r/${id}/api/diff`)).json()) as DiffResponse;
      return (diff.widgets ?? []).map(({ source }) => source);
    };

    const { id } = await openReview({ ...options, widgets: [inline] });
    findReview(id).attachWidgets([file]);
    await openReview(options);
    expect(await widgets(id)).toEqual([inline.source, 'flowchart LR\n  A-->B']);

    const before = (await poll('p', id)).review?.codeVersion ?? 0;
    writeFileSync(file, 'flowchart LR\n  A-->C');
    await vi.waitFor(
      async () => expect((await poll('p', id)).review?.codeVersion).toBeGreaterThan(before),
      4000,
    );

    await openReview({ ...options, widgetFiles: [file] });
    expect(await widgets(id)).toEqual(['flowchart LR\n  A-->C']);
    await openReview({ ...options, clearComments: true });
    expect(await widgets(id)).toEqual([]);
  });

  it('says why a review cannot open, and keeps the one already open', async () => {
    const repo = makeRepo('one');
    await openReview(optionsFor(repo));

    const options = { repoPath: repo, selection: createDiffSelection('HEAD', 'nope') };
    await expect(openReview(options)).rejects.toThrow('nope');
    expect(await list()).toHaveLength(1);
  });

  it('answers 404 for a review that is closed', async () => {
    const { id } = await openReview(optionsFor(makeRepo('one')));
    findReview(id).close();

    expect(await list()).toEqual([]);
    const closed = await fetch(`${base}/r/${id}/api/diff`);
    expect(closed.status).toBe(404);
    expect(await closed.json()).toEqual({ error: `No open review "${id}". None are open.` });

    const { id: other } = await openReview(optionsFor(makeRepo('two')));
    expect(await (await fetch(`${base}/r/nope/api/diff`)).json()).toEqual({
      error: `No open review "nope". Open reviews: ${other}.`,
    });
  });

  it('still shows open reviews after a restart, and forgets those of a removed worktree', async () => {
    const repo = makeRepo('one');
    const worktree = join(dir, 'side');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, env, stdio: 'pipe' });
    git('worktree', 'add', '-q', worktree);
    const kept = await openReview(optionsFor(repo));
    await openReview(optionsFor(worktree));
    expect(await list()).toHaveLength(2);

    await new Promise((resolve) => server.close(resolve));
    git('worktree', 'remove', '--force', worktree);
    server = await startHub(0, '127.0.0.1', 50);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    expect((await list()).map(({ id }) => id)).toEqual([kept.id]);
    expect((await fetch(`${base}/r/${kept.id}/api/diff`)).status).toBe(200);
  });

  it('tells a page what is open, and what changed on the review it shows', async () => {
    const { id } = await openReview(optionsFor(makeRepo('one')));
    const other = await openReview(optionsFor(makeRepo('two')));
    const before = await poll('p', id);
    expect(before.reviews).toHaveLength(2);

    await comment(other.id, 'elsewhere');
    expect((await poll('p', id)).review).toEqual(before.review);

    await comment(id, 'hello');
    const after = await poll('p', id);
    expect(after.review?.reviewVersion).toBeGreaterThan(before.review?.reviewVersion ?? 0);
    expect(after.review?.codeVersion).toBe(before.review?.codeVersion);
  });

  it('saves settings and tells every page about a new theme', async () => {
    const save = (client: object) =>
      fetch(`${base}/api/user-settings`, json({ client }, 'PUT')).then((r) => r.json());

    await save({ sidebarWidth: 320 });
    expect(await save({ appearance: { theme: 'dark' } })).toEqual({
      version: 1,
      client: { sidebarWidth: 320, appearance: { theme: 'dark' } },
    });

    expect((await poll('p')).appearance).toEqual({ theme: 'dark' });
    const saved = readFileSync(join(dir, 'config', 'config.json'), 'utf8');
    expect(JSON.parse(saved)).toMatchObject({ client: { sidebarWidth: 320 } });
    expect((await fetch(`${base}/api/user-settings`, json({ client: 1 }, 'PUT'))).status).toBe(400);
  });

  it('closes a review with its page only when asked to', async () => {
    const left = await openReview({ ...optionsFor(makeRepo('one')), endsWithPage: true });
    const kept = await openReview(optionsFor(makeRepo('two')));
    await poll('one', left.id);
    await poll('two', kept.id);
    const leave = (page: string) => fetch(`${base}/api/pages/${page}/leave`, { method: 'POST' });

    await leave('one');
    await leave('two');

    await vi.waitFor(
      async () => expect((await list()).map(({ id }) => id)).toEqual([kept.id]),
      4000,
    );
  });
});
