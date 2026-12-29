import { Fragment, memo, useMemo, useState } from 'react';

import { CommentForm } from '@/client/comments/CommentForm';
import { CommentThreadCard } from '@/client/comments/CommentThreadCard';
import { threadsOnLine, useLineCommenting } from '@/client/comments/useLineCommenting';
import type { ChunkProps } from '@/client/diff/diffChunkProps';
import { DiffLineRow } from '@/client/diff/DiffLineRow';
import { DEFAULT_DIFF_VIEW_MODE } from '@/client/diff/diffMode';
import { SideBySideDiffChunk } from '@/client/diff/SideBySideDiffChunk';
import { changeRunAt, wordDiffOf } from '@/client/diff/sideBySideLines';
import type { DiffSegment } from '@/client/diff/wordLevelDiff';
import type { DiffLine, DiffViewMode, LineSelection } from '@/types/diff';

type DiffChunkProps = ChunkProps & { mode?: DiffViewMode; isWholeFile?: boolean };

const placeOf = (line: DiffLine): LineSelection | null => {
  const lineNumber = line.newLineNumber || line.oldLineNumber;
  return lineNumber ? { side: line.type === 'delete' ? 'old' : 'new', lineNumber } : null;
};

function wordDiffsByLine(lines: DiffLine[]) {
  const segments = new Map<number, DiffSegment[]>();
  let i = 0;
  while (i < lines.length) {
    const { deleted, added, addStart, end } = changeRunAt(lines, i);
    for (const [k, line] of deleted.entries()) {
      const wordDiff = wordDiffOf(line, added[k]);
      if (!wordDiff) continue;
      segments.set(i + k, wordDiff.oldSegments);
      segments.set(addStart + k, wordDiff.newSegments);
    }
    i = Math.max(end, i + 1);
  }
  return segments;
}

export const DiffChunk = memo(function DiffChunk({
  mode = DEFAULT_DIFF_VIEW_MODE,
  isWholeFile = false,
  ...props
}: DiffChunkProps) {
  if (mode === 'split' && !isWholeFile) return <SideBySideDiffChunk {...props} />;
  return <UnifiedDiffChunk {...props} mode={mode} isWholeFile={isWholeFile} />;
});

function UnifiedDiffChunk({
  chunk,
  chunkIndex,
  threads,
  onAddComment,
  mode,
  cursor,
  fileIndex = 0,
  onLineClick,
  commentTrigger,
  onCommentTriggerHandled,
  filename,
  isWholeFile = false,
  ...threadProps
}: DiffChunkProps) {
  const { syntaxTheme } = threadProps;
  const {
    dragRange,
    commentRange,
    setSelectionAnchor,
    openRangeComment,
    handleCommentButtonMouseDown,
    dragTo,
    formProps,
  } = useLineCommenting({
    lines: chunk.lines,
    filename,
    onAddComment,
    commentTrigger,
    onCommentTriggerHandled,
    placeOf,
  });
  const [hoveredLine, setHoveredLine] = useState<number | null>(null);
  const wordDiffs = useMemo(() => wordDiffsByLine(chunk.lines), [chunk.lines]);
  const columnCount = isWholeFile ? 2 : 3;

  const selectionClass = (place: LineSelection | null): string => {
    if (!place) return '';
    const { side, lineNumber } = place;
    if (dragRange && lineNumber >= dragRange.start && lineNumber <= dragRange.end) {
      const first = lineNumber === dragRange.start ? ' drag-selected-first' : '';
      const last = lineNumber === dragRange.end ? ' drag-selected-last' : '';
      return `drag-selected${first}${last}`;
    }
    const isCommented =
      commentRange?.side === side &&
      lineNumber >= commentRange.start &&
      lineNumber <= commentRange.end;
    return isCommented ? 'comment-selected' : '';
  };

  return (
    <div className="bg-github-bg-primary">
      <table className="w-full table-fixed border-collapse font-mono text-sm leading-5">
        <tbody>
          {chunk.lines.map((line, index) => {
            const place = placeOf(line);
            const lineThreads = place ? threadsOnLine(threads, place.lineNumber, place.side) : [];
            const lineId = `file-${fileIndex}-chunk-${chunkIndex}-line-${index}`;
            const isSplitWholeFile = isWholeFile && mode === 'split';

            return (
              <Fragment key={index}>
                <DiffLineRow
                  line={line}
                  lineId={isSplitWholeFile ? `${lineId}-right` : lineId}
                  leftAnchorId={isSplitWholeFile ? `${lineId}-left` : undefined}
                  isCurrentLine={cursor?.chunkIndex === chunkIndex && cursor.lineIndex === index}
                  isHovered={hoveredLine === index && place !== null}
                  selectionClass={selectionClass(place)}
                  onMouseEnter={() => setHoveredLine(index)}
                  onMouseLeave={() => setHoveredLine(null)}
                  onMouseMove={() => place && dragTo(place.lineNumber)}
                  onCommentButtonMouseDown={(event) => handleCommentButtonMouseDown(event, place)}
                  onClick={(event) => {
                    if (event.shiftKey) event.preventDefault();
                    if (place && event.shiftKey) {
                      openRangeComment(place);
                      return;
                    }
                    if (place) setSelectionAnchor(place);
                    const side = line.type === 'delete' ? 'left' : 'right';
                    onLineClick?.(fileIndex, chunkIndex, index, side);
                  }}
                  syntaxTheme={syntaxTheme}
                  filename={filename}
                  diffSegments={wordDiffs.get(index)}
                  isWholeFile={isWholeFile}
                />

                {lineThreads.map((thread) => (
                  <tr key={thread.id} className="bg-github-bg-secondary">
                    <td colSpan={columnCount} className="p-0 border-t border-github-border">
                      <div className="flex justify-center">
                        <div className="w-full m-2 mx-4">
                          <CommentThreadCard thread={thread} {...threadProps} />
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}

                {place &&
                  commentRange?.side === place.side &&
                  commentRange.end === place.lineNumber && (
                    <tr className="bg-[var(--bg-secondary)]">
                      <td colSpan={columnCount} className="p-0">
                        <CommentForm {...formProps} syntaxTheme={syntaxTheme} />
                      </td>
                    </tr>
                  )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
