import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { git } from '@/git/git';
import { Worktree } from '@/git/worktree';
import { getUserConfigPath } from '@/utils/user-config';

import { readJson, writeJson } from '@/review/jsonFile';
import { listFolder } from '@/review/reviewStore';

export type SearchFrom = { near?: string };

export type RepoReviewFiles = {
  gitFolder: string;
  files: string[];
  refs: string[];
};

const reposFile = () => join(dirname(getUserConfigPath()), 'repos.json');

function readGitFolders(): string[] {
  const repos = readJson(reposFile());
  return Array.isArray(repos) ? repos.filter((repo) => typeof repo === 'string') : [];
}

export function rememberGitFolder(worktree: Worktree): boolean {
  const gitDir = worktree.sharedGitFolder();
  if (!gitDir) {
    return false;
  }
  const repos = readGitFolders();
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

function knownGitFolders(from: SearchFrom): string[] {
  const { near } = from;
  const here = near && new Worktree(near).sharedGitFolder();
  return [...new Set([...(here ? [here] : []), ...readGitFolders()])];
}

function reinsFoldersIn(gitFolder: string): string[] {
  const worktrees = join(gitFolder, 'worktrees');
  return [gitFolder, ...listFolder(worktrees).map((name) => join(worktrees, name))].map((folder) =>
    join(folder, 'reins'),
  );
}

export function reviewFolders(from: SearchFrom): string[] {
  return knownGitFolders(from).flatMap(reinsFoldersIn);
}

function savedIn(gitFolder: string): RepoReviewFiles {
  const files = reinsFoldersIn(gitFolder).flatMap((folder) => {
    const reviews = join(folder, 'reviews');
    return listFolder(reviews).map((name) => join(reviews, name));
  });
  let refs: string[] = [];
  try {
    refs = git(gitFolder, [
      '--git-dir',
      gitFolder,
      'for-each-ref',
      '--format=%(refname)',
      'refs/reins/',
    ])
      .split('\n')
      .filter(Boolean);
  } catch {}
  return { gitFolder, files, refs };
}

export function findSavedReviews(from: SearchFrom): RepoReviewFiles[] {
  return knownGitFolders(from)
    .map(savedIn)
    .filter(({ files, refs }) => files.length > 0 || refs.length > 0);
}

export function deleteSavedReviews(saved: RepoReviewFiles[]): void {
  for (const { gitFolder: gitDir, files, refs } of saved) {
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
