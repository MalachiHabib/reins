import { join, resolve } from 'node:path';

import { simpleGit, type SimpleGit } from 'simple-git';

import { DiffMode } from '@/types/watch';

type WatchedFolder = '.' | '.git';
type ModeWatch = { paths: WatchedFolder[]; ignore: string[]; gitFiles: string[] };

const GIT_FOLDER = /[/\\]\.git([/\\]|$)/;
const GIT_DATA = ['.git/objects/**', '.git/refs/**'];

const MODE_WATCHES: Record<DiffMode, ModeWatch> = {
  [DiffMode.DEFAULT]: {
    paths: ['.git'],
    ignore: [...GIT_DATA, 'node_modules/**'],
    gitFiles: ['HEAD'],
  },
  [DiffMode.WORKING]: {
    paths: ['.', '.git'],
    ignore: [...GIT_DATA, 'node_modules/**'],
    gitFiles: ['index', 'HEAD'],
  },
  [DiffMode.STAGED]: { paths: ['.git'], ignore: GIT_DATA, gitFiles: ['index', 'HEAD'] },
  [DiffMode.DOT]: {
    paths: ['.', '.git'],
    ignore: [...GIT_DATA, '.git/FETCH_HEAD', '.git/ORIG_HEAD', '.git/logs/**', 'node_modules/**'],
    gitFiles: ['HEAD'],
  },
  [DiffMode.SPECIFIC]: { paths: [], ignore: [], gitFiles: [] },
};

type Subscription = { unsubscribe: () => Promise<void> };

export class FileWatcherService {
  private subscriptions: Subscription[] = [];
  private debounceTimer: NodeJS.Timeout | undefined;

  async start(
    diffMode: DiffMode,
    repoPath: string,
    onChange: () => void,
    debounceMs = 300,
  ): Promise<void> {
    await this.stop();
    if (diffMode === DiffMode.SPECIFIC) {
      console.log('🔍 File watching disabled (specific commit comparison)');
      return;
    }

    const notify = (): void => {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = setTimeout(onChange, debounceMs);
    };

    try {
      await this.watch(MODE_WATCHES[diffMode], repoPath, notify);
    } catch (error) {
      console.error('❌ Failed to start file watcher:', error);
      throw error;
    }
  }

  private async watch(mode: ModeWatch, repoPath: string, onChange: () => void): Promise<void> {
    const { subscribe } = await import('@/git/nativeWatcher');
    const git = simpleGit(repoPath);

    for (const watched of mode.paths) {
      const folder = watched === '.git' ? await gitFolder(git, repoPath) : join(repoPath, watched);

      async function handleEvents(error: Error | null, events: { path: string }[]): Promise<void> {
        if (error) {
          console.error(`Watch error for ${watched}:`, error);
          return;
        }

        const candidates = events
          .map((event) => event.path)
          .filter((path) => isWatched(path, watched, mode));
        const hasChanged = await hasRelevantPath(candidates, watched, repoPath, git);
        if (hasChanged) {
          onChange();
        }
      }

      try {
        const subscription = (await subscribe(folder, handleEvents, {
          ignore: mode.ignore,
        })) as Subscription;
        this.subscriptions.push(subscription);
      } catch (error) {
        console.warn(`⚠️  Could not watch ${folder}:`, error);
      }
    }
  }

  async stop(): Promise<void> {
    clearTimeout(this.debounceTimer);
    const stopping = this.subscriptions;
    this.subscriptions = [];
    await Promise.all(
      stopping.map((subscription) =>
        subscription.unsubscribe().catch((error: unknown) => {
          console.warn('Error unsubscribing from file watcher:', error);
        }),
      ),
    );
  }
}

function gitFolder(git: SimpleGit, repoPath: string): Promise<string> {
  return git.revparse(['--git-dir']).then(
    (folder) => resolve(repoPath, folder.trim()),
    () => join(repoPath, '.git'),
  );
}

function isGitignored(git: SimpleGit, path: string): Promise<boolean> {
  return git.checkIgnore([path]).then(
    (ignored) => ignored.length > 0,
    () => false,
  );
}

function isWatched(path: string, watched: WatchedFolder, mode: ModeWatch): boolean {
  const isIgnored = mode.ignore.some((pattern) => matchesPattern(path, pattern));
  if (isIgnored) {
    return false;
  }
  if (watched === '.git') {
    const fileName = path.replace(/.*[/\\]/, '');
    return mode.gitFiles.includes(fileName);
  }
  return true;
}

function matchesPattern(filePath: string, pattern: string): boolean {
  const regex = pattern.replaceAll('**', '.*').replaceAll('*', '[^/]*');
  return new RegExp(regex).test(filePath);
}

async function hasRelevantPath(
  paths: string[],
  watched: WatchedFolder,
  repoPath: string,
  git: SimpleGit,
): Promise<boolean> {
  if (watched === '.git') {
    return paths.length > 0;
  }

  const sourcePaths = paths
    .filter((path) => !GIT_FOLDER.test(path.replace(repoPath, '')))
    .map((path) => path.replace(`${repoPath}/`, ''));
  for (const path of sourcePaths) {
    const isIgnored = await isGitignored(git, path);
    if (!isIgnored) {
      return true;
    }
  }
  return false;
}
