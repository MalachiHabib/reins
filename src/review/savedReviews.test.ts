import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Worktree } from '@/git/worktree';
import { ReviewStore } from '@/review/reviewStore';
import { deleteSavedReviews, findSavedReviews, rememberGitFolder } from '@/review/savedReviews';

describe('saved reviews', () => {
  let dir: string;
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  );
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: 'pipe' }).trim();

  const makeRepo = (name: string) => {
    const repo = join(dir, name);
    execFileSync('git', ['init', '-q', '-b', 'main', repo], { env });
    git(repo, 'config', 'user.email', 'test@example.com');
    git(repo, 'config', 'user.name', 'Test');
    writeFileSync(join(repo, 'a.txt'), 'one\n');
    git(repo, 'add', '.');
    git(repo, 'commit', '-qm', 'one');
    return repo;
  };
  const saveReview = (repo: string) => {
    const store = ReviewStore.forWorktree(new Worktree(repo));
    store.writeSaved('key', {
      comments: [],
      rounds: [],
      questions: [],
      hiddenGlobs: [],
      sendCount: 0,
    });
    store.keepSnapshot('key', 1, store.snapshotNow());
    rememberGitFolder(new Worktree(repo));
  };

  beforeEach(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), 'reins-saved-')));
    vi.stubEnv('REINS_CONFIG_DIR', join(dir, 'config'));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  it('finds every opened repo and worktree from anywhere, and deletes only what reins saved', () => {
    const one = makeRepo('one');
    const two = makeRepo('two');
    const worktree = join(dir, 'one-worktree');
    git(one, 'worktree', 'add', '-q', '-b', 'side', worktree);
    [one, worktree, two].forEach(saveReview);
    writeFileSync(join(one, 'a.txt'), 'not committed\n');
    const before = git(one, 'for-each-ref', 'refs/heads');

    const saved = findSavedReviews({ near: dir });
    expect(
      saved.map(({ gitFolder: gitDir, files, refs }) => [gitDir, files.length, refs.length]),
    ).toEqual([
      [join(one, '.git'), 2, 2],
      [join(two, '.git'), 1, 1],
    ]);

    deleteSavedReviews(saved);

    expect(findSavedReviews({ near: one })).toEqual([]);
    expect(findSavedReviews({ near: two })).toEqual([]);
    expect(git(one, 'for-each-ref', 'refs/heads')).toBe(before);
    expect(git(one, 'status', '--short')).toBe('M a.txt');
  });

  it('finds the repo it is run in, even if it was never noted', () => {
    const repo = makeRepo('old');
    ReviewStore.forWorktree(new Worktree(repo)).writeSaved('key', {
      comments: [],
      rounds: [],
      questions: [],
      hiddenGlobs: [],
      sendCount: 0,
    });

    expect(findSavedReviews({ near: repo })).toHaveLength(1);
  });

  it('skips a repo that is gone', () => {
    const repo = makeRepo('gone');
    saveReview(repo);
    rmSync(repo, { recursive: true });

    expect(findSavedReviews({ near: dir })).toEqual([]);
    expect(() => deleteSavedReviews([])).not.toThrow();
    expect(existsSync(join(dir, 'config', 'repos.json'))).toBe(false);
  });
});
