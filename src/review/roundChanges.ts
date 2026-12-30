import { type GitDiffParser, splitGitPatch } from '@/git/git-diff';
import { changedLines } from '@/git/changedLines';

import { type ReviewContents, ReviewError, type Round } from '@/review/model';
import type { ReviewStore } from '@/review/reviewStore';
import {
  buildThreadHistory,
  hunksHolding,
  parseHunks,
  type ThreadHistory,
} from '@/review/threadHistory';

type Options = {
  read: () => ReviewContents;
  store: ReviewStore;
  parser: GitDiffParser;
};

type PatchRequest = {
  from: string;
  to: string;
  currentSnapshot: string;
  paths: string[];
  context: number;
};

export class RoundChanges {
  private readonly patches = new Map<string, string>();

  constructor(private readonly options: Options) {}

  histories() {
    const currentSnapshot = this.options.store.snapshotNow();
    if (!currentSnapshot) {
      return {};
    }
    return Object.fromEntries(
      this.historiesUntil(currentSnapshot).map(({ id, file, history }) => {
        const segments = history.segments.map((segment) => {
          const withContext = this.patch({
            from: segment.from,
            to: segment.to,
            currentSnapshot,
            paths: [file],
            context: 3,
          });
          const near = hunksHolding(withContext, parseHunks(segment.patch), file);
          return { ...segment, chunks: this.chunksOf(near) };
        });
        return [id, { ...history, segments }];
      }),
    );
  }

  changesOutsideThreads(roundNumber: number) {
    const { from, to } = this.snapshotsAround(roundNumber);
    const currentSnapshot = this.takeSnapshot();
    const explained = new Set(
      this.historiesUntil(currentSnapshot).flatMap(({ file, history }) =>
        history.segments
          .filter((segment) => segment.round === roundNumber)
          .flatMap((segment) => parseHunks(segment.patch))
          .map((hunk) => `${file}:${hunk.oldStart}`),
      ),
    );
    return splitGitPatch(this.patch({ from, to, currentSnapshot, paths: [], context: 0 })).flatMap(
      (patch) => {
        const path = this.options.parser.parsePatch(patch)[0]?.path;
        if (!path) {
          return [];
        }
        const hunks = parseHunks(patch).filter(
          (hunk) => !explained.has(`${path}:${hunk.oldStart}`),
        );
        if (hunks.length === 0) {
          return [];
        }
        const chunks = this.chunksOf(
          hunksHolding(
            this.patch({ from, to, currentSnapshot, paths: [path], context: 3 }),
            hunks,
            path,
          ),
        );
        const changes = hunks.map((hunk) => hunk.text).join('\n');
        return chunks.length > 0 ? [{ path, chunks, patch: changes }] : [];
      },
    );
  }

  linesChangedSince(roundNumber: number) {
    return changedLines(
      this.filesBetween(this.snapshotsAround(roundNumber).from, this.takeSnapshot()),
    );
  }

  filesChangedIn(roundNumber: number) {
    const { from, to } = this.snapshotsAround(roundNumber);
    return this.filesBetween(from, to);
  }

  private filesBetween(from: string, to: string) {
    const patch = this.options.store.worktree.patchBetween(from, to);
    return patch ? this.options.parser.parsePatch(patch) : [];
  }

  private takeSnapshot(): string {
    const snapshot = this.options.store.snapshotNow();
    if (!snapshot) {
      throw new ReviewError('missing', 'Could not read the working tree');
    }
    return snapshot;
  }

  private snapshotsAround(roundNumber: number): { from: string; to: string } {
    const { rounds } = this.options.read();
    const snapshotOf = (wanted: number) =>
      rounds.find((round) => round.number === wanted)?.snapshot;
    const from = snapshotOf(roundNumber);
    if (!from) {
      throw new ReviewError('missing', `No snapshot for round ${roundNumber}`);
    }
    return { from, to: snapshotOf(roundNumber + 1) ?? this.takeSnapshot() };
  }

  private historiesUntil(
    currentSnapshot: string,
  ): { id: string; file: string; history: ThreadHistory }[] {
    const { comments, rounds } = this.options.read();
    return comments.flatMap(({ id, on, snapshot, messages }) => {
      if (on === 'review' || on.side === 'old' || !snapshot) {
        return [];
      }
      const { file } = on;
      const writtenAt = messages[0]?.at ?? '';
      const snapshots = [
        { round: 0, commit: snapshot },
        ...rounds
          .filter((round): round is Round & { snapshot: string } =>
            Boolean(round.snapshot && round.sentAt >= writtenAt),
          )
          .map((round) => ({ round: round.number, commit: round.snapshot })),
        { round: -1, commit: currentSnapshot },
      ];
      const history = buildThreadHistory(on.start, on.end, snapshots, (from, to) =>
        this.patch({ from, to, currentSnapshot, paths: [file], context: 0 }),
      );
      return [{ id, file, history }];
    });
  }

  private patch(request: PatchRequest): string {
    const { from, to, currentSnapshot, paths, context } = request;
    const key = `${from}:${to}:${context}:${paths.join('\0')}`;
    const cachedPatch = this.patches.get(key);
    if (cachedPatch !== undefined) {
      return cachedPatch;
    }
    const patch = this.options.store.worktree.patchBetween(from, to, { paths, context });
    if (to !== currentSnapshot) {
      this.patches.set(key, patch);
    }
    return patch;
  }

  private chunksOf(patch: string) {
    return patch ? (this.options.parser.parsePatch(patch)[0]?.chunks ?? []) : [];
  }
}
