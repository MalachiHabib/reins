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
type FileContent = Omit<FileExpandedState, 'expandedRanges'>;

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

  const readLines = useCallback(
    (path: string, ref: string | undefined): Promise<string[]> | undefined => {
      if (!ref) {
        return undefined;
      }
      const query = fileTextQuery(review, path, ref, diffIdentity);
      return queryClient.fetchQuery(query).then(splitFileLines, () => []);
    },
    [diffIdentity, queryClient, review],
  );

  const loadContent = useCallback(
    async (file: DiffFile): Promise<FileContent> => {
      const known = stateOf(expandedStateRef.current, file);
      if (known.oldContent && known.newContent) {
        return known;
      }

      const refs = refsOf(file, baseCommitish, targetCommitish);
      const [oldContent, newContent] = await Promise.all([
        readLines(file.oldPath || file.path, refs.oldRef),
        readLines(file.path, refs.newRef),
      ]);
      return withKnown(contentOf(oldContent, newContent), known);
    },
    [baseCommitish, targetCommitish, readLines],
  );

  const changeRanges = useCallback(
    async (file: DiffFile, change: (ranges: ExpandedRange[]) => ExpandedRange[]) => {
      if (isStdinDiff) {
        return;
      }

      const revision = revisionRef.current;
      setIsLoading(true);
      try {
        const loaded = await loadContent(file);
        if (revisionRef.current !== revision) {
          return;
        }

        setExpandedState((prev) => {
          const current = stateOf(prev, file);
          const content = withKnown(current, loaded);
          const expandedRanges = change(current.expandedRanges);
          return { ...prev, [file.path]: { ...content, expandedRanges } };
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
      changeRanges(file, (ranges) => {
        const alreadyExpanded = expandedCount(ranges, chunkIndex, direction);
        return withRange(ranges, { chunkIndex, direction, count: alreadyExpanded + count });
      }),
    [changeRanges],
  );

  const expandAllBetweenChunks = useCallback(
    (file: DiffFile, chunkIndex: number, hidden: number) =>
      changeRanges(file, (ranges) => {
        const up = expandedCount(ranges, chunkIndex, 'up');
        const downFromPrevious = expandedCount(ranges, chunkIndex - 1, 'down');
        const count = up + downFromPrevious + hidden;
        const others = withoutRange(ranges, chunkIndex - 1, 'down');
        return withRange(others, { chunkIndex, direction: 'up', count });
      }),
    [changeRanges],
  );

  const prefetchFileContent = useCallback(
    async (file: DiffFile) => {
      const { oldRef, newRef } = refsOf(file, baseCommitish, targetCommitish);
      const hasNoRefs = !oldRef && !newRef;
      if (isStdinDiff || hasNoRefs || isCounted(stateOf(expandedStateRef.current, file))) {
        return;
      }

      const revision = revisionRef.current;
      try {
        const counts = await queryClient.fetchQuery({
          queryKey: ['line-count', review, file.path, oldRef, newRef, file.oldPath, diffIdentity],
          queryFn: () =>
            fileService.lineCount(review, file.path, { oldRef, newRef, oldPath: file.oldPath }),
          staleTime: 0,
          gcTime: 0,
        });
        if (revisionRef.current !== revision) {
          return;
        }

        setExpandedState((prev) => {
          const current = stateOf(prev, file);
          if (isCounted(current)) {
            return prev;
          }
          const counted = {
            ...current,
            oldTotalLines: counts.oldLineCount,
            newTotalLines: counts.newLineCount,
          };
          return { ...prev, [file.path]: counted };
        });
        setLastUpdatedAt((prev) => prev + 1);
      } catch {}
    },
    [baseCommitish, targetCommitish, isStdinDiff, queryClient, review, diffIdentity],
  );

  const getMergedChunks = useCallback(
    (file: DiffFile) => mergeChunks(file, stateOf(expandedState, file)),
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

function stateOf(expandedState: ExpandedLinesState, file: DiffFile): FileExpandedState {
  const state = expandedState[file.path];
  if (state === undefined) {
    return NOTHING_EXPANDED;
  }
  return state;
}

function refsOf(
  file: DiffFile,
  baseCommitish: string | undefined,
  targetCommitish: string | undefined,
): { oldRef: string | undefined; newRef: string | undefined } {
  if (file.status === 'added') {
    return { oldRef: undefined, newRef: targetCommitish };
  }
  if (file.status === 'deleted') {
    return { oldRef: baseCommitish, newRef: undefined };
  }
  return { oldRef: baseCommitish, newRef: targetCommitish };
}

function isCounted(state: FileExpandedState): boolean {
  return state.oldTotalLines !== undefined || state.newTotalLines !== undefined;
}

function contentOf(
  oldContent: string[] | undefined,
  newContent: string[] | undefined,
): FileContent {
  return {
    oldContent,
    newContent,
    oldTotalLines: oldContent && oldContent.length,
    newTotalLines: newContent && newContent.length,
  };
}

function withKnown(content: FileContent, known: FileContent): FileContent {
  return {
    oldContent: content.oldContent ?? known.oldContent,
    newContent: content.newContent ?? known.newContent,
    oldTotalLines: content.oldTotalLines ?? known.oldTotalLines,
    newTotalLines: content.newTotalLines ?? known.newTotalLines,
  };
}

function mergeChunks(file: DiffFile, state: FileExpandedState): MergedChunk[] {
  const merged: MergedChunk[] = [];
  file.chunks.forEach((chunk, index) => {
    const above = linesAbove(file, index, state);
    const below = linesBelow(file, index, state);
    const lines = [...above, ...chunk.lines, ...below];
    const hiddenLinesBefore = hiddenBefore(file, index, state);
    const hiddenLinesAfter = hiddenAfter(file, index, state);

    const previous = merged.at(-1);
    if (previous !== undefined && hiddenLinesBefore === 0) {
      merged[merged.length - 1] = {
        ...withLines(previous, [...previous.lines, ...lines]),
        originalIndices: [...previous.originalIndices, index],
        hiddenLinesAfter,
      };
      return;
    }

    merged.push({
      ...withLines(chunk, lines),
      originalIndices: [index],
      hiddenLinesBefore,
      hiddenLinesAfter,
    });
  });
  return merged;
}

function linesAbove(file: DiffFile, index: number, state: FileExpandedState): DiffLine[] {
  const chunk = file.chunks[index];
  const wanted = expandedCount(state.expandedRanges, index, 'up');
  if (chunk === undefined || wanted === 0) {
    return [];
  }

  const count = Math.min(wanted, chunk.oldStart - firstLineAfter(file.chunks[index - 1]));
  const start = { old: chunk.oldStart - count, new: chunk.newStart - count };
  return expandedLines(state, start, count);
}

function linesBelow(file: DiffFile, index: number, state: FileExpandedState): DiffLine[] {
  const chunk = file.chunks[index];
  const wanted = expandedCount(state.expandedRanges, index, 'down');
  if (chunk === undefined || wanted === 0) {
    return [];
  }

  const start = { old: firstLineAfter(chunk), new: chunk.newStart + chunk.newLines };
  const next = file.chunks[index + 1];
  if (next !== undefined) {
    return expandedLines(state, start, Math.min(wanted, next.oldStart - start.old));
  }

  const lastLine = state.oldTotalLines || start.old - 1;
  return expandedLines(state, start, Math.min(wanted, lastLine - start.old + 1));
}

function firstLineAfter(chunk: DiffChunk | undefined): number {
  if (chunk === undefined) {
    return 1;
  }
  return chunk.oldStart + chunk.oldLines;
}

function expandedLines(
  state: FileExpandedState,
  start: { old: number; new: number },
  count: number,
): ExpandedLine[] {
  return Array.from({ length: Math.max(0, count) }, (_, i) => {
    const oldLineNumber = start.old + i;
    const newLineNumber = start.new + i;
    return {
      type: 'normal',
      content: contentAt(state, oldLineNumber, newLineNumber),
      oldLineNumber,
      newLineNumber,
      isExpanded: true,
    };
  });
}

function contentAt(state: FileExpandedState, oldLine: number, newLine: number): string {
  const { oldContent = [], newContent = [] } = state;
  return oldContent[oldLine - 1] ?? newContent[newLine - 1] ?? '';
}

function hiddenBefore(file: DiffFile, index: number, state: FileExpandedState): number {
  const chunk = file.chunks[index];
  if (chunk === undefined || isOneSided(file)) {
    return 0;
  }

  const shownAbove = expandedCount(state.expandedRanges, index, 'up');
  const shownBelowPrevious = expandedCount(state.expandedRanges, index - 1, 'down');
  const hidden = chunk.oldStart - firstLineAfter(file.chunks[index - 1]);
  return Math.max(0, hidden - shownAbove - shownBelowPrevious);
}

function hiddenAfter(file: DiffFile, index: number, state: FileExpandedState): number {
  const chunk = file.chunks[index];
  const isLast = index === file.chunks.length - 1;
  if (chunk === undefined || !isLast || isOneSided(file)) {
    return 0;
  }

  const total = state.oldTotalLines || state.newTotalLines || 0;
  const shownBelow = expandedCount(state.expandedRanges, index, 'down');
  return Math.max(0, total - firstLineAfter(chunk) + 1 - shownBelow);
}

function isOneSided(file: DiffFile): boolean {
  return file.status === 'added' || file.status === 'deleted';
}

function withLines<T extends DiffChunk>(chunk: T, lines: DiffLine[]): T {
  const isUnchanged = lines.length === chunk.lines.length;
  if (isUnchanged) {
    return chunk;
  }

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

function expandedCount(ranges: ExpandedRange[], chunkIndex: number, direction: Direction): number {
  const range = ranges.find(
    (each) => each.chunkIndex === chunkIndex && each.direction === direction,
  );
  if (range === undefined) {
    return 0;
  }
  return range.count;
}

function withRange(ranges: ExpandedRange[], range: ExpandedRange): ExpandedRange[] {
  return [...withoutRange(ranges, range.chunkIndex, range.direction), range];
}

function withoutRange(
  ranges: ExpandedRange[],
  chunkIndex: number,
  direction: Direction,
): ExpandedRange[] {
  return ranges.filter((range) => range.chunkIndex !== chunkIndex || range.direction !== direction);
}
