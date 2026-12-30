import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve, sep } from 'node:path';

import { git, gitDiff, tryGit } from '@/git/git';

export type RepoState = {
  branch: string;
  isDirty: boolean;
  isPushed: boolean;
  canPush: boolean;
};

type RelativePath =
  | { ok: true; path: string }
  | { ok: false; error: 'Invalid file path' | 'File path outside repository' };

type PatchOptions = { paths?: string[]; context?: number };

export class Worktree {
  readonly path: string;

  constructor(path: string) {
    this.path = resolve(path);
  }

  head(): string | undefined {
    return tryGit(this.path, ['rev-parse', '--verify', '-q', 'HEAD']);
  }

  branch(): string | undefined {
    return tryGit(this.path, ['rev-parse', '--abbrev-ref', 'HEAD']);
  }

  state(): RepoState | null {
    try {
      const branch = git(this.path, ['branch', '--show-current']);
      const isDirty = git(this.path, ['--no-optional-locks', 'status', '--porcelain']) !== '';
      const isPushed = git(this.path, ['branch', '-r', '--contains', 'HEAD']) !== '';
      const canPush = branch !== '' && !isPushed && git(this.path, ['remote']) !== '';
      return { branch, isDirty, isPushed, canPush };
    } catch {
      return null;
    }
  }

  gitPath(name: string): string | undefined {
    const path = tryGit(this.path, ['rev-parse', '--git-path', name]);
    return path && resolve(this.path, path);
  }

  sharedGitFolder(): string | undefined {
    return tryGit(this.path, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  }

  relativePath(filepath: unknown): RelativePath {
    if (typeof filepath !== 'string' || filepath.length === 0) {
      return { ok: false, error: 'Invalid file path' };
    }

    const path = filepath.replaceAll('\\', '/');
    if (isAbsolute(filepath) || path.startsWith('/') || path.split('/').includes('..')) {
      return { ok: false, error: 'File path outside repository' };
    }

    const resolved = resolve(this.path, path);
    if (resolved !== this.path && !resolved.startsWith(`${this.path}${sep}`)) {
      return { ok: false, error: 'File path outside repository' };
    }

    return { ok: true, path };
  }

  snapshot(): string | undefined {
    const folder = mkdtempSync(join(tmpdir(), 'reins-snapshot-'));
    try {
      const realIndex = this.gitPath('index');
      const index = join(folder, 'index');
      if (realIndex && existsSync(realIndex)) {
        cpSync(realIndex, index, { preserveTimestamps: true });
      }
      const env = { GIT_INDEX_FILE: index };
      git(this.path, ['add', '-A'], env);
      const tree = git(this.path, ['write-tree'], env);
      const head = this.head();
      const parent = head ? ['-p', head] : [];
      return git(this.path, ['commit-tree', tree, ...parent, '-m', 'reins snapshot']);
    } catch {
      return undefined;
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }

  keepSnapshot(name: string, commit: string): void {
    tryGit(this.path, ['update-ref', `refs/reins/${name}`, commit]);
  }

  patchBetween(from: string, to: string, options: PatchOptions = {}): string {
    const { paths = [], context = 3 } = options;
    try {
      return gitDiff(this.path, [`-U${context}`, from, to, '--', ...paths]);
    } catch {
      return '';
    }
  }
}
