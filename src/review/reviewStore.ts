import { createHash } from 'node:crypto';
import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import type { Worktree } from '@/git/worktree';
import type { ReviewOptions } from '@/types/reviews';

import type { AgentActivity } from '@/review/agentPresence';
import type { CommitProgress } from '@/review/commitFlow';
import { readJson, writeJson } from '@/review/jsonFile';
import { withLock } from '@/review/lock';
import type { ReviewContents } from '@/review/model';

export type SavedReview = ReviewContents & {
  sendCount: number;
};

export type OpenReview = {
  id: string;
  selectionKey: string;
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
  hiddenGlobs: [],
  sendCount: 0,
});

export class ReviewStore {
  constructor(
    private readonly folder: string,
    readonly worktree: Worktree,
  ) {}

  static forWorktree(worktree: Worktree): ReviewStore {
    const folder = worktree.gitPath('reins');
    if (!folder) {
      throw new Error(`${worktree.path} is not in a git repository`);
    }
    return new ReviewStore(folder, worktree);
  }

  static listOpenIn(folder: string): OpenReview[] {
    return listFolder(join(folder, 'open'))
      .filter((name) => name.endsWith('.json'))
      .map((name) => readJson(join(folder, 'open', name)) as OpenReview | undefined)
      .filter((open) => open !== undefined);
  }

  whileLocked<T>(action: () => T): T {
    return withLock(join(this.folder, 'lock'), action);
  }

  readSaved(selectionKey: string): SavedReview {
    const saved = readJson(this.savedFile(selectionKey)) as Partial<SavedReview> | undefined;
    return { ...nothingSaved(), ...saved };
  }

  writeSaved(selectionKey: string, review: SavedReview): void {
    writeJson(this.savedFile(selectionKey), review);
  }

  deleteSaved(selectionKey: string): void {
    rmSync(this.savedFile(selectionKey), { force: true });
  }

  readOpen(id: string): OpenReview | undefined {
    return readJson(this.openFile(id)) as OpenReview | undefined;
  }

  readOpenWithSelection(selectionKey: string): OpenReview[] {
    return ReviewStore.listOpenIn(this.folder).filter((open) => open.selectionKey === selectionKey);
  }

  writeOpen(open: OpenReview): void {
    writeJson(this.openFile(open.id), open);
  }

  deleteOpen(id: string): void {
    rmSync(this.openFile(id), { force: true });
    rmSync(this.listeningFile(id), { force: true });
  }

  lastListeningAt(id: string): number {
    return Number(readJson(this.listeningFile(id)) ?? 0);
  }

  recordListening(id: string): void {
    writeJson(this.listeningFile(id), Date.now());
  }

  snapshotNow(): string | undefined {
    return this.worktree.snapshot();
  }

  keepSnapshot(selectionKey: string, label: string | number, snapshot: string | undefined): void {
    if (snapshot) {
      this.worktree.keepSnapshot(`${this.nameFor(selectionKey)}/${label}`, snapshot);
    }
  }

  private nameFor(selectionKey: string): string {
    return createHash('sha256')
      .update(`${this.worktree.path}\n${selectionKey}`)
      .digest('hex')
      .slice(0, 16);
  }

  private savedFile(selectionKey: string): string {
    return join(this.folder, 'reviews', `${this.nameFor(selectionKey)}.json`);
  }

  private openFile(id: string): string {
    return join(this.folder, 'open', `${id}.json`);
  }

  private listeningFile(id: string): string {
    return join(this.folder, 'open', `${id}.listening`);
  }
}

export function listFolder(folder: string): string[] {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
}
