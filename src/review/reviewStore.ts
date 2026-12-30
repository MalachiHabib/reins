import { createHash } from 'node:crypto';
import { readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { tryGit } from '@/git/git';
import { keepSnapshot, snapshotWorkingTree } from '@/git/snapshot';
import type { ReviewOptions } from '@/types/reviews';

import type { AgentActivity } from '@/review/agentPresence';
import type { CommitProgress } from '@/review/commitFlow';
import { readJson, writeJson } from '@/review/jsonFile';
import { withLock } from '@/review/lock';
import type { ReviewContents } from '@/review/model';

export type SavedReview = ReviewContents & {
  sends: number;
};

export type OpenReview = {
  id: string;
  key: string;
  repoPath: string;
  branch: string;
  hue: number;
  startedAt: string;
  version: number;
  options: Omit<ReviewOptions, 'comments' | 'repoPath'>;
  commit: CommitProgress;
  agent: AgentActivity;
  takenMessages: string[];
};

const nothingSaved = (): SavedReview => ({
  comments: [],
  rounds: [],
  questions: [],
  hidden: [],
  sends: 0,
});

export class ReviewStore {
  constructor(
    private readonly folder: string,
    private readonly repoPath: string,
  ) {}

  static in(repoPath: string): ReviewStore {
    const folder = tryGit(repoPath, ['rev-parse', '--git-path', 'reins']);
    if (!folder) {
      throw new Error(`${repoPath} is not in a git repository`);
    }
    return new ReviewStore(resolve(repoPath, folder), repoPath);
  }

  static openIn(folder: string): OpenReview[] {
    return listFolder(join(folder, 'open'))
      .filter((name) => name.endsWith('.json'))
      .map((name) => readJson(join(folder, 'open', name)) as OpenReview | undefined)
      .filter((open) => open !== undefined);
  }

  locked<T>(act: () => T): T {
    return withLock(join(this.folder, 'lock'), act);
  }

  read(selectionKey: string): SavedReview {
    const saved = readJson(this.savedFile(selectionKey)) as Partial<SavedReview> | undefined;
    return { ...nothingSaved(), ...saved };
  }

  write(selectionKey: string, review: SavedReview): void {
    writeJson(this.savedFile(selectionKey), review);
  }

  clear(selectionKey: string): void {
    rmSync(this.savedFile(selectionKey), { force: true });
  }

  readOpen(id: string): OpenReview | undefined {
    return readJson(this.openFile(id)) as OpenReview | undefined;
  }

  openOn(selectionKey: string): OpenReview[] {
    return ReviewStore.openIn(this.folder).filter(({ key }) => key === selectionKey);
  }

  writeOpen(open: OpenReview): void {
    writeJson(this.openFile(open.id), open);
  }

  close(id: string): void {
    rmSync(this.openFile(id), { force: true });
    rmSync(this.heardFile(id), { force: true });
  }

  heardAt(id: string): number {
    return Number(readJson(this.heardFile(id)) ?? 0);
  }

  hear(id: string): void {
    writeJson(this.heardFile(id), Date.now());
  }

  snapshotNow(): string | undefined {
    return snapshotWorkingTree(this.repoPath);
  }

  keep(selectionKey: string, label: string | number, commit: string | undefined): void {
    if (commit) {
      keepSnapshot(this.repoPath, `${this.nameFor(selectionKey)}/${label}`, commit);
    }
  }

  private nameFor(selectionKey: string): string {
    return createHash('sha256')
      .update(`${this.repoPath}\n${selectionKey}`)
      .digest('hex')
      .slice(0, 16);
  }

  private savedFile(selectionKey: string): string {
    return join(this.folder, 'reviews', `${this.nameFor(selectionKey)}.json`);
  }

  private openFile(id: string): string {
    return join(this.folder, 'open', `${id}.json`);
  }

  private heardFile(id: string): string {
    return join(this.folder, 'open', `${id}.heard`);
  }
}

export function listFolder(folder: string): string[] {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
}
