import { join, resolve } from 'node:path';

import { simpleGit, type SimpleGit } from 'simple-git';

import { DiffMode } from '@/types/watch';

type ModeWatch = { paths: ('.' | '.git')[]; ignore: string[]; gitFiles: string[] };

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

function matchesPattern(filePath: string, pattern: string): boolean {
  const regex = pattern.replaceAll('**', '.*').replaceAll('*', '[^/]*');
  return new RegExp(regex).test(filePath);
}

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

    const changed = () => {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = setTimeout(onChange, debounceMs);
    };
    try {
      await this.watch(MODE_WATCHES[diffMode], repoPath, changed);
    } catch (error) {
      console.error('❌ Failed to start file watcher:', error);
      throw error;
    }
  }

  private async watch(
    { paths, ignore, gitFiles }: ModeWatch,
    repoPath: string,
    onChange: () => void,
  ): Promise<void> {
    const { subscribe } = await import('@/git/nativeWatcher');
    const git = simpleGit(repoPath);

    const isRelevant = async (watched: '.' | '.git', path: string) => {
      if (ignore.some((pattern) => matchesPattern(path, pattern))) return false;
      if (watched === '.git') return gitFiles.includes(path.replace(/.*[/\\]/, ''));
      if (/[/\\]\.git([/\\]|$)/.test(path.replace(repoPath, ''))) return false;
      return !(await isGitignored(git, path.replace(`${repoPath}/`, '')));
    };

    for (const watched of paths) {
      const folder = watched === '.git' ? await gitFolder(git, repoPath) : join(repoPath, watched);
      try {
        const subscription = (await subscribe(
          folder,
          async (error, events) => {
            if (error) {
              console.error(`Watch error for ${watched}:`, error);
              return;
            }
            for (const { path } of events) {
              if (!(await isRelevant(watched, path))) continue;
              onChange();
              return;
            }
          },
          { ignore },
        )) as Subscription;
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

const gitFolder = (git: SimpleGit, repoPath: string): Promise<string> =>
  git.revparse(['--git-dir']).then(
    (folder) => resolve(repoPath, folder.trim()),
    () => join(repoPath, '.git'),
  );

const isGitignored = (git: SimpleGit, path: string): Promise<boolean> =>
  git.checkIgnore([path]).then(
    (ignored) => ignored.length > 0,
    () => false,
  );
