import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { git } from '@/git/git';
import { Worktree } from '@/git/worktree';
import { getUserConfigPath } from '@/utils/user-config';

import { readJson, writeJson } from '@/review/jsonFile';
import { listFolder } from '@/review/reviewStore';

export type LookNear = { near?: string };

export type SavedReviews = {
  gitDir: string;
  files: string[];
  refs: string[];
};

const reposFile = () => join(dirname(getUserConfigPath()), 'repos.json');

function readRepos(): string[] {
  const repos = readJson(reposFile());
  return Array.isArray(repos) ? repos.filter((repo) => typeof repo === 'string') : [];
}

export function rememberRepo(worktree: Worktree): boolean {
  const gitDir = worktree.sharedGitFolder();
  if (!gitDir) {
    return false;
  }
  const repos = readRepos();
  if (repos.includes(gitDir)) {
    return true;
  }
  try {
    writeJson(reposFile(), [...repos, gitDir]);
    return true;
  } catch {
    return false;
  }
}

function knownRepos({ near }: LookNear): string[] {
  const here = near && new Worktree(near).sharedGitFolder();
  return [...new Set([...(here ? [here] : []), ...readRepos()])];
}

function foldersIn(gitDir: string): string[] {
  const worktrees = join(gitDir, 'worktrees');
  return [gitDir, ...listFolder(worktrees).map((name) => join(worktrees, name))].map((folder) =>
    join(folder, 'reins'),
  );
}

export function reviewFolders(where: LookNear): string[] {
  return knownRepos(where).flatMap(foldersIn);
}

function savedIn(gitDir: string): SavedReviews {
  const files = foldersIn(gitDir).flatMap((folder) => {
    const reviews = join(folder, 'reviews');
    return listFolder(reviews).map((name) => join(reviews, name));
  });
  let refs: string[] = [];
  try {
    refs = git(gitDir, ['--git-dir', gitDir, 'for-each-ref', '--format=%(refname)', 'refs/reins/'])
      .split('\n')
      .filter(Boolean);
  } catch {}
  return { gitDir, files, refs };
}

export function findSavedReviews(where: LookNear): SavedReviews[] {
  return knownRepos(where)
    .map(savedIn)
    .filter(({ files, refs }) => files.length > 0 || refs.length > 0);
}

export function deleteSavedReviews(saved: SavedReviews[]): void {
  for (const { gitDir, files, refs } of saved) {
    for (const file of files) {
      rmSync(file, { force: true });
    }
    if (refs.length === 0) {
      continue;
    }
    execFileSync('git', ['--git-dir', gitDir, 'update-ref', '--stdin'], {
      input: refs.map((ref) => `delete ${ref}\n`).join(''),
      stdio: ['pipe', 'ignore', 'pipe'],
      windowsHide: true,
    });
  }
  rmSync(reposFile(), { force: true });
}
