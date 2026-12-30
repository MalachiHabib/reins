import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { changedLines } from '@/git/changedLines';
import { GitDiffParser } from '@/git/git-diff';
import { Worktree } from '@/git/worktree';

const changesIn = (patch: string) =>
  changedLines(new GitDiffParser(new Worktree('.')).parsePatch(patch));

describe('changedLines', () => {
  it('reads the new-side lines each hunk touched', () => {
    const patch = [
      'diff --git a/src/a.ts b/src/a.ts',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -1,3 +1,4 @@',
      ' one',
      '-two',
      '+TWO',
      '+three',
      ' four',
      '@@ -10,3 +11,2 @@',
      ' ten',
      '-eleven',
      ' twelve',
    ].join('\n');

    expect(changesIn(patch)).toEqual([
      {
        path: 'src/a.ts',
        ranges: [
          { start: 2, end: 3 },
          { start: 12, end: 12 },
        ],
        added: 2,
        removed: 2,
      },
    ]);
  });
});

describe('Worktree snapshots', () => {
  let repo: string;
  let worktree: Worktree;
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  );
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: repo, encoding: 'utf8', env }).trim();

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'reins-snapshot-test-'));
    worktree = new Worktree(repo);
    git('init', '-q');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'Test');
    writeFileSync(join(repo, 'a.txt'), 'one\n');
    git('add', '.');
    git('commit', '-qm', 'init');
  });

  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  it('records edits and new files without touching the index', () => {
    const before = worktree.snapshot();
    writeFileSync(join(repo, 'a.txt'), 'one\ntwo\n');
    writeFileSync(join(repo, 'b.txt'), 'new\n');
    const after = worktree.snapshot();

    expect(before).toBeDefined();
    const changes = changesIn(worktree.patchBetween(before!, after!));
    expect(changes.map((change) => change.path).toSorted()).toEqual(['a.txt', 'b.txt']);
    expect(git('status', '--porcelain', 'b.txt')).toBe('?? b.txt');
  });

  it('records an edit made in the same second as the last commit, to a file of the same size', () => {
    const file = join(repo, 'a.txt');
    const second = 1_700_000_000;
    git('config', 'core.trustctime', 'false');
    utimesSync(file, second, second);
    git('add', '--renormalize', 'a.txt');
    git('update-index', '--refresh');
    utimesSync(join(repo, '.git', 'index'), second, second);
    writeFileSync(file, 'two\n');
    utimesSync(file, second, second);

    expect(changesIn(worktree.patchBetween('HEAD', worktree.snapshot()!))).toMatchObject([
      { path: 'a.txt', added: 1, removed: 1 },
    ]);
  });

  it('counts changed lines that look like patch headers', () => {
    writeFileSync(join(repo, 'a.sql'), '-- old\nselect 1;\n');
    const before = worktree.snapshot();
    writeFileSync(join(repo, 'a.sql'), '++ new\nselect 1;\n');
    const after = worktree.snapshot();

    expect(changesIn(worktree.patchBetween(before!, after!))).toEqual([
      { path: 'a.sql', ranges: [{ start: 1, end: 1 }], added: 1, removed: 1 },
    ]);
  });

  it('names files with spaces and accents as they are on disk', () => {
    const before = worktree.snapshot();
    writeFileSync(join(repo, 'my file.txt'), 'new\n');
    writeFileSync(join(repo, 'é.txt'), 'new\n');
    const after = worktree.snapshot();

    const changes = changesIn(worktree.patchBetween(before!, after!));
    expect(changes.map(({ path }) => path).toSorted()).toEqual(['my file.txt', 'é.txt']);
  });

  it('returns a patch over 64 MB whole', () => {
    const before = worktree.snapshot();
    writeFileSync(join(repo, 'big.txt'), `${'x'.repeat(1023)}\n`.repeat(66 * 1024));
    const after = worktree.snapshot();

    expect(worktree.patchBetween(before!, after!).length).toBeGreaterThan(64 * 1024 * 1024);
  });
});
