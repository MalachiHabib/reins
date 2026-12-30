import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CommitState } from '@/review/commitRequest';
import type { Review } from '@/review/review';
import { createDiffSelection } from '@/utils/diffSelection';

import { serveTestReview } from '@/server/testReview';

describe('finishing a review', () => {
  let dir: string;
  let repo: string;
  let server: Server | undefined;
  let base: string;
  let review: Review;
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  );
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: repo, encoding: 'utf8', env, stdio: 'pipe' }).trim();

  const launch = async () => {
    const started = await serveTestReview({
      selection: createDiffSelection('HEAD', '.'),
      repoPath: repo,
    });
    server = started.server;
    review = started.review;
    base = `http://localhost:${started.port}`;
  };
  const stop = async () => {
    server?.closeAllConnections();
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
    server = undefined;
  };

  const post = (path: string, body: object = {}) =>
    fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const read = async <T>(path: string) => (await (await fetch(`${base}${path}`)).json()) as T;
  const state = () => read<CommitState>('/api/commit');
  const sends = () => review.agentStatus().sendCount;
  const rounds = async () =>
    (await read<{ rounds: { number: number; doneAt?: string }[] }>('/api/review')).rounds;
  const agentWaitsAgain = () => review.recordAgentWaiting(sends());
  const proposeAndApprove = async () => {
    await post('/api/commit/request');
    review.commit.propose('feat: two');
    agentWaitsAgain();
    await post('/api/commit/approve', { message: 'feat: two, edited' });
  };

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'reins-commit-'));
    vi.stubEnv('REINS_CONFIG_DIR', join(dir, 'config'));
    repo = join(dir, 'repo');
    execFileSync('git', ['init', '-q', '--bare', join(dir, 'remote.git')], { env });
    execFileSync('git', ['init', '-q', '-b', 'feature', repo], { env });
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'Test');
    git('config', 'commit.gpgsign', 'false');
    git('remote', 'add', 'origin', join(dir, 'remote.git'));
    writeFileSync(join(repo, 'a.txt'), 'one\n');
    git('add', '-A');
    git('commit', '-qm', 'one');
    writeFileSync(join(repo, 'a.txt'), 'two\n');
    await launch();
  });

  afterEach(async () => {
    await stop();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  it('goes from a proposed message to a commit to a push, as git shows each one', async () => {
    expect((await state()).repo).toEqual({
      branch: 'feature',
      isDirty: true,
      isPushed: false,
      canPush: true,
    });

    await proposeAndApprove();
    const approved = review.textForAgent();
    expect(approved).toContain('feat: two, edited');
    expect(approved).toContain("Don't push");

    git('commit', '-qam', 'feat: two, edited');
    agentWaitsAgain();
    const committed = await state();
    expect(committed.request?.status).toBe('committed');
    expect(committed.repo).toMatchObject({ isDirty: false, isPushed: false, canPush: true });

    expect((await post('/api/commit/push')).status).toBe(200);
    expect(review.textForAgent()).toContain('The reviewer said to push');
    git('push', '-q', 'origin', 'feature');
    agentWaitsAgain();
    const pushed = await state();
    expect(pushed.request?.status).toBe('committed');
    expect(pushed.repo).toMatchObject({ isPushed: true, canPush: false });
    expect((await post('/api/commit/push')).status).toBe(409);
  });

  it('asks again when the agent came back without committing', async () => {
    await proposeAndApprove();
    agentWaitsAgain();

    expect((await state()).request).toMatchObject({
      status: 'proposed',
      message: 'feat: two, edited',
    });
  });

  it('wakes the agent without starting a round, and numbers the next round on from the last', async () => {
    await post('/api/sends');
    agentWaitsAgain();
    await proposeAndApprove();
    expect(sends()).toBe(3);
    expect((await rounds()).map((round) => round.number)).toEqual([1]);

    await post('/api/sends');
    agentWaitsAgain();
    const after = await rounds();
    expect(after.map((round) => round.number)).toEqual([1, 2]);
    expect(after[1]?.doneAt).toEqual(expect.any(String));
  });

  it('drops the request when the reviewer sends more feedback', async () => {
    await post('/api/commit/request');
    await post('/api/sends');

    expect((await state()).request).toBeNull();
    expect(() => review.commit.propose('late')).toThrow('has not asked for a commit');
  });

  it('refuses to push while the agent is still on the commit', async () => {
    await proposeAndApprove();

    expect((await post('/api/commit/push')).status).toBe(409);
  });

  it('keeps the rounds when the commit moves the base of the review', async () => {
    await post('/api/sends');
    agentWaitsAgain();
    await proposeAndApprove();
    git('commit', '-qam', 'feat: two, edited');
    agentWaitsAgain();

    await read('/api/diff?base=HEAD&target=.&reload=1');
    expect((await rounds()).map((round) => round.number)).toEqual([1]);
  });

  it('counts sends on from a relaunch, so a waiting agent misses none', async () => {
    await post('/api/sends');
    await post('/api/commit/request');
    await stop();
    await launch();

    expect(sends()).toBe(2);
  });
});
