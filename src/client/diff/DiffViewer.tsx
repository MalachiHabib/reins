import { memo, useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';

import type { AddLineComment } from '@/client/diff/diffChunkProps';
import { DiffViewerHeader } from '@/client/diff/DiffViewerHeader';
import type { WholeFile } from '@/client/diff/fileView';
import { FileLevelTokensProvider } from '@/client/syntax/FileLevelTokensContext';
import { isWholeFileHighlightExtension } from '@/client/syntax/languageDetection';
import { useFileLevelTokens } from '@/client/syntax/useFileLevelTokens';
import type { CommentThread, FileComment } from '@/client/types';
import { getViewerForFile } from '@/client/viewers/registry';
import type { ExpandLines, FileProps } from '@/client/viewers/types';
import type { DiffChunk, DiffFile } from '@/types/diff';
import { lineSpan } from '@/utils/lineSpan';

type DiffViewerProps = FileProps & {
  reviewedFiles: Set<string>;
  isChangedSinceViewed?: boolean;
  onToggleReviewed: (path: string) => void;
  collapsedFiles: Set<string>;
  onToggleCollapsed: (path: string) => void;
  onToggleAllCollapsed: (shouldCollapse: boolean) => void;
  onAddComment: (comment: FileComment) => Promise<void>;
  isFocused?: boolean;
  expandLines: ExpandLines;
  prefetchFileContent: (file: DiffFile) => Promise<void>;
  diffVersion?: number;
  wantsWholeFile?: boolean;
  wholeFile?: WholeFile;
  wholeFileUnavailableReason?: string;
  onToggleWholeFile?: (path: string) => void;
};

const startOf = (chunk: DiffChunk, isOld: boolean) => (isOld ? chunk.oldStart : chunk.newStart);

const lengthOf = (chunk: DiffChunk, isOld: boolean) => (isOld ? chunk.oldLines : chunk.newLines);

function hasThreadAbove(threads: CommentThread[], file: DiffFile, chunkIndex: number): boolean {
  const above = file.chunks[chunkIndex - 1];
  const below = file.chunks[chunkIndex];
  return threads.some(({ side, line }) => {
    const isOld = side === 'old';
    const gapStart = above ? startOf(above, isOld) + lengthOf(above, isOld) : 1;
    const gapEnd = below ? startOf(below, isOld) - 1 : Infinity;
    const [first, last] = lineSpan(line);
    return Math.min(first, last) <= gapEnd && Math.max(first, last) >= gapStart;
  });
}

function noteOnWholeFile(
  wholeFile: DiffViewerProps['wholeFile'],
  unavailableReason: string | undefined,
  isShowing: boolean,
): string | null {
  if (unavailableReason) return `${unavailableReason} Showing the diff.`;
  if (wholeFile?.status === 'unavailable') {
    return `Can't show the whole file: ${wholeFile.reason} Showing the diff.`;
  }
  if (!isShowing) return 'Loading the whole file...';
  const isEmpty = wholeFile?.status === 'ready' && wholeFile.chunk.lines.length === 0;
  return isEmpty ? 'This file is empty.' : null;
}

export const DiffViewer = memo(function DiffViewer({
  reviewedFiles,
  isChangedSinceViewed = false,
  onToggleReviewed,
  collapsedFiles,
  onToggleCollapsed,
  onToggleAllCollapsed,
  onAddComment,
  isFocused = false,
  expandLines,
  prefetchFileContent,
  diffVersion,
  wantsWholeFile = false,
  wholeFile,
  wholeFileUnavailableReason,
  onToggleWholeFile,
  ...fileProps
}: DiffViewerProps) {
  const {
    file,
    threads,
    baseCommitish,
    targetCommitish,
    mergedChunks,
    isExpandLoading,
    expandAllBetweenChunks,
  } = fileProps;
  const isCollapsed = collapsedFiles.has(file.path);
  const containerRef = useRef<HTMLDivElement>(null);
  const [isVisible, setIsVisible] = useState(false);

  const viewer = getViewerForFile(file);
  const hasBlobContent = baseCommitish !== 'stdin' && targetCommitish !== 'stdin';
  const canExpandHiddenLines = hasBlobContent && (viewer.canExpandHiddenLines?.(file) ?? false);
  const wholeFileHighlight = viewer.id === 'default' && isWholeFileHighlightExtension(file.path);
  const isShowingWholeFile =
    wantsWholeFile && wholeFile?.status === 'ready' && mergedChunks[0] === wholeFile.chunk;
  const wholeFileNote = wantsWholeFile
    ? noteOnWholeFile(wholeFile, wholeFileUnavailableReason, isShowingWholeFile)
    : null;

  useEffect(() => {
    if (!canExpandHiddenLines) return;
    const el = containerRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setIsVisible(true);
      },
      { rootMargin: '200px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [canExpandHiddenLines]);

  useEffect(() => {
    if (isVisible && !isCollapsed && canExpandHiddenLines) {
      void prefetchFileContent(file);
    }
  }, [isVisible, isCollapsed, canExpandHiddenLines, file, prefetchFileContent]);

  const handleAddComment = useCallback<AddLineComment>(
    (line, body, codeContent, side) =>
      onAddComment({ file: file.path, line, body, codeContent, side }),
    [file.path, onAddComment],
  );

  useEffect(() => {
    if (isCollapsed || isExpandLoading || !canExpandHiddenLines || isShowingWholeFile) return;

    for (const { originalIndices, hiddenLinesBefore } of mergedChunks) {
      const [index] = originalIndices;
      if (index === undefined || hiddenLinesBefore <= 0) continue;
      if (hasThreadAbove(threads, file, index)) {
        void expandAllBetweenChunks(file, index, hiddenLinesBefore);
      }
    }
    const last = mergedChunks.at(-1);
    const lastIndex = last?.originalIndices.at(-1);
    if (last && lastIndex !== undefined && last.hiddenLinesAfter > 0) {
      if (hasThreadAbove(threads, file, lastIndex + 1)) {
        void expandLines(file, lastIndex, 'down', last.hiddenLinesAfter);
      }
    }
  }, [
    threads,
    expandAllBetweenChunks,
    expandLines,
    file,
    isCollapsed,
    isExpandLoading,
    mergedChunks,
    canExpandHiddenLines,
    isShowingWholeFile,
  ]);

  const fileLevelTokens = useFileLevelTokens({
    file,
    enabled: wholeFileHighlight,
    baseCommitish,
    targetCommitish,
    reloadKey: diffVersion,
  });

  return (
    <div
      ref={containerRef}
      className="bg-github-bg-primary"
      style={{ '--line-number-width': '4em' } as CSSProperties}
    >
      <DiffViewerHeader
        file={file}
        isCollapsed={isCollapsed}
        isFocused={isFocused}
        isReviewed={reviewedFiles.has(file.path)}
        isChangedSinceViewed={isChangedSinceViewed}
        onToggleCollapsed={onToggleCollapsed}
        onToggleAllCollapsed={onToggleAllCollapsed}
        onToggleReviewed={onToggleReviewed}
        codeView={
          onToggleWholeFile && !wholeFileUnavailableReason
            ? { isWholeFile: wantsWholeFile, onToggle: () => onToggleWholeFile(file.path) }
            : undefined
        }
      />

      {!isCollapsed && (
        <FileLevelTokensProvider value={fileLevelTokens}>
          {wholeFileNote && (
            <div className="border-b border-github-border px-4 py-2 text-xs text-github-text-muted">
              {wholeFileNote}
            </div>
          )}
          <div className="isolate overflow-y-auto">
            <viewer.Component
              {...fileProps}
              isWholeFile={isShowingWholeFile}
              expandHiddenLines={expandLines}
              onAddComment={handleAddComment}
            />
          </div>
        </FileLevelTokensProvider>
      )}
    </div>
  );
});
