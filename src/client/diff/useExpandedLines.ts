import { useQueryClient } from '@tanstack/react-query';
import { useState, useCallback, useRef, useEffect } from 'react';

import type {
  DiffFile,
  DiffChunk,
  DiffLine,
  ExpandedLine,
  ExpandedLinesState,
  ExpandedRange,
  FileExpandedState,
} from '@/types/diff';
import { fileService, fileTextQuery } from '@/client/api/fileService';
import { useReviewAddress } from '@/client/page/ReviewAddressContext';
import { splitFileLines } from '@/client/diff/fileView';

const DEFAULT_EXPAND_COUNT = 20;
const NOTHING_EXPANDED: FileExpandedState = { expandedRanges: [] };

type Direction = ExpandedRange['direction'];

type UseExpandedLinesOptions = {
  baseCommitish?: string;
  targetCommitish?: string;
  diffIdentity?: string | number;
};

export type MergedChunk = {
  originalIndices: number[];
  hiddenLinesBefore: number;
  hiddenLinesAfter: number;
} & DiffChunk;

function expandedLines(
  { oldContent, newContent }: FileExpandedState,
  start: { old: number; new: number },
  count: number,
): ExpandedLine[] {
  return Array.from({ length: Math.max(0, count) }, (_, i) => {
    const oldLineNumber = start.old + i;
    const newLineNumber = start.new + i;
    return {
      type: 'normal',
      content: oldContent?.[oldLineNumber - 1] ?? newContent?.[newLineNumber - 1] ?? '',
      oldLineNumber,
      newLineNumber,
      isExpanded: true,
    };
  });
}

function linesAbove(file: DiffFile, index: number, state: FileExpandedState, wanted: number) {
  const chunk = file.chunks[index];
  if (!chunk || wanted === 0) return [];
  const previous = file.chunks[index - 1];
  const lastShown = previous ? previous.oldStart + previous.oldLines - 1 : 0;
  const count = Math.min(wanted, chunk.oldStart - 1 - lastShown);
  return expandedLines(state, { old: chunk.oldStart - count, new: chunk.newStart - count }, count);
}

function linesBelow(file: DiffFile, index: number, state: FileExpandedState, wanted: number) {
  const chunk = file.chunks[index];
  if (!chunk || wanted === 0) return [];
  const start = { old: chunk.oldStart + chunk.oldLines, new: chunk.newStart + chunk.newLines };
  const next = file.chunks[index + 1];
  const lastHidden = next ? next.oldStart - 1 : state.oldTotalLines || start.old - 1;
  return expandedLines(state, start, Math.min(wanted, lastHidden - start.old + 1));
}

function withLines<T extends DiffChunk>(chunk: T, lines: DiffLine[]): T {
  const first = lines[0];
  const last = lines.at(-1);
  const oldStart = first?.oldLineNumber ?? chunk.oldStart;
  const newStart = first?.newLineNumber ?? chunk.newStart;
  const oldEnd = last?.oldLineNumber ?? chunk.oldStart + chunk.oldLines - 1;
  const newEnd = last?.newLineNumber ?? chunk.newStart + chunk.newLines - 1;
  return {
    ...chunk,
    lines,
    oldStart,
    newStart,
    oldLines: oldEnd - oldStart + 1,
    newLines: newEnd - newStart + 1,
  };
}

const expandedCount = (ranges: ExpandedRange[], chunkIndex: number, direction: Direction) =>
  ranges.find((range) => range.chunkIndex === chunkIndex && range.direction === direction)?.count ??
  0;

function withRange(ranges: ExpandedRange[], range: ExpandedRange): ExpandedRange[] {
  const { chunkIndex, direction } = range;
  const others = ranges.filter(
    (other) => other.chunkIndex !== chunkIndex || other.direction !== direction,
  );
  return [...others, range];
}

function hiddenLines(file: DiffFile, index: number, state: FileExpandedState) {
  const chunk = file.chunks[index];
  const isOneSided = file.status === 'added' || file.status === 'deleted';
  if (!chunk || isOneSided) return { before: 0, after: 0 };
  const expanded = (chunkIndex: number, direction: Direction) =>
    expandedCount(state.expandedRanges, chunkIndex, direction);

  const previous = file.chunks[index - 1];
  const hiddenFrom = previous ? previous.oldStart + previous.oldLines : 1;
  const shownBefore = expanded(index, 'up') + expanded(index - 1, 'down');
  const before = Math.max(0, chunk.oldStart - hiddenFrom - shownBefore);
  if (file.chunks[index + 1]) return { before, after: 0 };

  const total = state.oldTotalLines || state.newTotalLines || 0;
  const end = chunk.oldStart + chunk.oldLines - 1;
  return { before, after: Math.max(0, total - end - expanded(index, 'down')) };
}

function mergeChunks(file: DiffFile, state: FileExpandedState): MergedChunk[] {
  const merged: MergedChunk[] = [];
  for (const [index, chunk] of file.chunks.entries()) {
    const up = expandedCount(state.expandedRanges, index, 'up');
    const down = expandedCount(state.expandedRanges, index, 'down');
    const lines = [
      ...linesAbove(file, index, state, up),
      ...chunk.lines,
      ...linesBelow(file, index, state, down),
    ];
    const { before, after } = hiddenLines(file, index, state);
    const previous = merged.at(-1);
    if (previous && before === 0) {
      merged[merged.length - 1] = {
        ...withLines(previous, [...previous.lines, ...lines]),
        originalIndices: [...previous.originalIndices, index],
        hiddenLinesAfter: after,
      };
    } else {
      merged.push({
        ...(up || down ? withLines(chunk, lines) : chunk),
        originalIndices: [index],
        hiddenLinesBefore: before,
        hiddenLinesAfter: after,
      });
    }
  }
  return merged;
}

export function useExpandedLines({
  baseCommitish,
  targetCommitish,
  diffIdentity,
}: UseExpandedLinesOptions) {
  const review = useReviewAddress();
  const queryClient = useQueryClient();
  const isStdinDiff = baseCommitish === 'stdin' || targetCommitish === 'stdin';
  const [expandedState, setExpandedState] = useState<ExpandedLinesState>({});
  const [isLoading, setIsLoading] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(0);
  const expandedStateRef = useRef<ExpandedLinesState>({});
  expandedStateRef.current = expandedState;
  const revisionRef = useRef(0);

  useEffect(() => {
    revisionRef.current += 1;
    expandedStateRef.current = {};
    setExpandedState({});
    setIsLoading(false);
    setLastUpdatedAt(0);
  }, [baseCommitish, targetCommitish, diffIdentity]);

  const loadContent = useCallback(
    async (file: DiffFile): Promise<FileExpandedState> => {
      const known = expandedStateRef.current[file.path] ?? NOTHING_EXPANDED;
      if (known.oldContent && known.newContent) return known;

      const read = async (path: string, ref: string | undefined) => {
        if (!ref) return undefined;
        const query = fileTextQuery(review, path, ref, diffIdentity);
        return queryClient.fetchQuery(query).then(splitFileLines, () => []);
      };
      const [oldContent, newContent] = await Promise.all([
        file.status === 'added' ? undefined : read(file.oldPath || file.path, baseCommitish),
        file.status === 'deleted' ? undefined : read(file.path, targetCommitish),
      ]);
      return {
        expandedRanges: known.expandedRanges,
        oldContent: oldContent ?? known.oldContent,
        newContent: newContent ?? known.newContent,
        oldTotalLines: oldContent?.length ?? known.oldTotalLines,
        newTotalLines: newContent?.length ?? known.newTotalLines,
      };
    },
    [baseCommitish, targetCommitish, diffIdentity, queryClient, review],
  );

  const changeRanges = useCallback(
    async (file: DiffFile, change: (ranges: ExpandedRange[]) => ExpandedRange[]) => {
      const revision = revisionRef.current;
      setIsLoading(true);
      try {
        const loaded = isStdinDiff ? null : await loadContent(file);
        if (!loaded || revisionRef.current !== revision) return;

        setExpandedState((prev) => {
          const current = prev[file.path];
          return {
            ...prev,
            [file.path]: {
              oldContent: current?.oldContent ?? loaded.oldContent,
              newContent: current?.newContent ?? loaded.newContent,
              oldTotalLines: current?.oldTotalLines ?? loaded.oldTotalLines,
              newTotalLines: current?.newTotalLines ?? loaded.newTotalLines,
              expandedRanges: change(current?.expandedRanges ?? loaded.expandedRanges),
            },
          };
        });
        setLastUpdatedAt((prev) => prev + 1);
      } finally {
        setIsLoading(false);
      }
    },
    [isStdinDiff, loadContent],
  );

  const expandLines = useCallback(
    (file: DiffFile, chunkIndex: number, direction: Direction, count = DEFAULT_EXPAND_COUNT) =>
      changeRanges(file, (ranges) =>
        withRange(ranges, {
          chunkIndex,
          direction,
          count: expandedCount(ranges, chunkIndex, direction) + count,
        }),
      ),
    [changeRanges],
  );

  const expandAllBetweenChunks = useCallback(
    (file: DiffFile, chunkIndex: number, hidden: number) =>
      changeRanges(file, (ranges) => {
        const up = expandedCount(ranges, chunkIndex, 'up');
        const downFromPrevious = expandedCount(ranges, chunkIndex - 1, 'down');
        const count = up + downFromPrevious + hidden;
        const others = ranges.filter(
          (range) => range.chunkIndex !== chunkIndex - 1 || range.direction !== 'down',
        );
        return withRange(others, { chunkIndex, direction: 'up', count });
      }),
    [changeRanges],
  );

  const prefetchFileContent = useCallback(
    async (file: DiffFile) => {
      const isCounted = (state: FileExpandedState | undefined) =>
        state?.oldTotalLines !== undefined || state?.newTotalLines !== undefined;
      const oldRef = file.status === 'added' ? undefined : baseCommitish;
      const newRef = file.status === 'deleted' ? undefined : targetCommitish;
      if (isStdinDiff || isCounted(expandedStateRef.current[file.path])) return;
      if (!oldRef && !newRef) return;

      const revision = revisionRef.current;
      try {
        const { oldLineCount, newLineCount } = await queryClient.fetchQuery({
          queryKey: ['line-count', review, file.path, oldRef, newRef, file.oldPath, diffIdentity],
          queryFn: () =>
            fileService.lineCount(review, file.path, { oldRef, newRef, oldPath: file.oldPath }),
          staleTime: 0,
          gcTime: 0,
        });
        if (revisionRef.current !== revision) return;

        setExpandedState((prev) => {
          const current = prev[file.path] ?? NOTHING_EXPANDED;
          if (isCounted(current)) return prev;
          const counted = { ...current, oldTotalLines: oldLineCount, newTotalLines: newLineCount };
          return { ...prev, [file.path]: counted };
        });
        setLastUpdatedAt((prev) => prev + 1);
      } catch {}
    },
    [baseCommitish, targetCommitish, isStdinDiff, queryClient, review, diffIdentity],
  );

  const getMergedChunks = useCallback(
    (file: DiffFile) => mergeChunks(file, expandedState[file.path] ?? NOTHING_EXPANDED),
    [expandedState],
  );

  return {
    expandedState,
    isLoading,
    lastUpdatedAt,
    expandLines,
    expandAllBetweenChunks,
    prefetchFileContent,
    getMergedChunks,
  };
}
