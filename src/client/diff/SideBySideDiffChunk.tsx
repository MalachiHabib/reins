import { Fragment, useMemo, useState, type MouseEvent } from 'react';

import { CommentButton } from '@/client/comments/CommentButton';
import { CommentForm } from '@/client/comments/CommentForm';
import { CommentThreadCard } from '@/client/comments/CommentThreadCard';
import { threadsOnLine, useLineCommenting } from '@/client/comments/useLineCommenting';
import type { ChunkProps } from '@/client/diff/diffChunkProps';
import { lineColor, LINE_NUMBER_CLASS } from '@/client/diff/lineStyles';
import { LineText } from '@/client/diff/LineText';
import { toSideBySideLines, type SideBySideLine } from '@/client/diff/sideBySideLines';
import { useFileLevelTokensLookup } from '@/client/syntax/FileLevelTokensContext';
import type { DiffLine, DiffSide, LineSelection } from '@/types/diff';

const CURSOR_SIDE = { old: 'left', new: 'right' } as const;
const HALF_ROW_CLASS = { old: 'justify-start', new: 'justify-end' };

const placeOf = (line: DiffLine): LineSelection | null =>
  line.type !== 'delete' && line.newLineNumber
    ? { side: 'new', lineNumber: line.newLineNumber }
    : null;

function placeUnder(target: EventTarget, row: SideBySideLine) {
  if (!(target instanceof HTMLElement)) return null;
  const cell = target.closest<HTMLElement>('[data-side]');
  if (!cell) return null;
  const side: DiffSide = cell.dataset.side === 'old' ? 'old' : 'new';
  const half = row[side];
  return half ? { side, lineNumber: half.lineNumber, index: half.index } : null;
}

export function SideBySideDiffChunk({
  chunk,
  chunkIndex,
  threads,
  onAddComment,
  cursor = null,
  fileIndex = 0,
  onLineClick,
  commentTrigger,
  onCommentTriggerHandled,
  filename,
  ...threadProps
}: ChunkProps) {
  const { syntaxTheme } = threadProps;
  const { getOldTokens, getNewTokens } = useFileLevelTokensLookup();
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
  const [hoveredLine, setHoveredLine] = useState<LineSelection | null>(null);
  const rows = useMemo(() => toSideBySideLines(chunk), [chunk]);

  const handleRowClick = (event: MouseEvent, row: SideBySideLine) => {
    if (event.shiftKey) event.preventDefault();
    const place = dragRange ? null : placeUnder(event.target, row);
    if (!place) return;
    const { index, ...selection } = place;
    if (event.shiftKey) {
      openRangeComment(selection);
      return;
    }
    setSelectionAnchor(selection);
    onLineClick?.(fileIndex, chunkIndex, index, CURSOR_SIDE[place.side]);
  };

  const handleMouseMove = (event: MouseEvent, row: SideBySideLine) => {
    const place = placeUnder(event.target, row);
    if (place) {
      const { side, lineNumber } = place;
      setHoveredLine((prev) =>
        prev?.side === side && prev.lineNumber === lineNumber ? prev : { side, lineNumber },
      );
    }
    const draggedOver = dragRange && row[dragRange.side];
    if (draggedOver) dragTo(draggedOver.lineNumber);
  };

  const selectionClass = (side: DiffSide, lineNumber: number | undefined): string => {
    const isWithin = (range: typeof commentRange) =>
      range?.side === side &&
      lineNumber !== undefined &&
      lineNumber >= range.start &&
      lineNumber <= range.end;
    if (dragRange && isWithin(dragRange)) {
      const first = lineNumber === dragRange.start ? ' after:border-t-2' : '';
      const last = lineNumber === dragRange.end ? ' after:border-b-2' : '';
      return `after:bg-blue-100 after:absolute after:inset-0 after:opacity-30 after:border-l-4 after:border-blue-500 after:pointer-events-none${first}${last}`;
    }
    return isWithin(commentRange)
      ? 'after:bg-diff-selected-bg after:absolute after:inset-0 after:border-l-5 after:border-l-diff-selected-border after:pointer-events-none'
      : '';
  };

  const renderHalf = (row: SideBySideLine, side: DiffSide) => {
    const half = row[side];
    const cursorSide = CURSOR_SIDE[side];
    const isAtCursor =
      half !== undefined &&
      cursor?.side === cursorSide &&
      cursor.chunkIndex === chunkIndex &&
      cursor.lineIndex === half.index;
    const cursorClass = isAtCursor ? 'keyboard-cursor' : '';
    const isHovered =
      half && hoveredLine?.side === side && hoveredLine.lineNumber === half.lineNumber;
    return (
      <>
        <td
          id={half && `file-${fileIndex}-chunk-${chunkIndex}-line-${half.index}-${cursorSide}`}
          data-side={side}
          className={`${LINE_NUMBER_CLASS} overflow-visible ${cursorClass}`}
        >
          <span className="relative">{half?.lineNumber}</span>
          {isHovered && (
            <CommentButton
              onMouseDown={(event) =>
                handleCommentButtonMouseDown(event, { side, lineNumber: half.lineNumber })
              }
            />
          )}
        </td>
        <td
          data-side={side}
          className={`w-1/2 p-0 align-top relative ${side === 'old' ? 'border-r border-github-border' : ''} ${half ? lineColor(half.line) : 'bg-github-bg-secondary'} ${selectionClass(side, half?.lineNumber)} ${cursorClass}`}
        >
          {half && (
            <div className="flex items-center relative min-h-[20px] px-3">
              <LineText
                content={half.line.content}
                lineNumber={side === 'old' ? half.line.oldLineNumber : half.line.newLineNumber}
                getTokens={side === 'old' ? getOldTokens : getNewTokens}
                segments={row.wordLevelDiff?.[side === 'old' ? 'oldSegments' : 'newSegments']}
                className="flex-1"
                syntaxTheme={syntaxTheme}
                filename={filename}
              />
            </div>
          )}
        </td>
      </>
    );
  };

  return (
    <div className="bg-github-bg-primary overflow-hidden">
      <table className="w-full table-fixed border-collapse font-mono text-sm leading-5">
        <tbody>
          {rows.map((row, rowIndex) => {
            const rowThreads = [
              ...(row.old ? threadsOnLine(threads, row.old.lineNumber, 'old') : []),
              ...(row.new ? threadsOnLine(threads, row.new.lineNumber, 'new') : []),
            ];

            return (
              <Fragment key={rowIndex}>
                <tr
                  data-diff-line-row="true"
                  data-new-line={row.new?.lineNumber}
                  className="group cursor-pointer"
                  onClick={(event) => handleRowClick(event, row)}
                  onMouseEnter={(event) => handleMouseMove(event, row)}
                  onMouseMove={(event) => handleMouseMove(event, row)}
                  onMouseLeave={() => setHoveredLine(null)}
                >
                  {renderHalf(row, 'old')}
                  {renderHalf(row, 'new')}
                </tr>

                {rowThreads.length > 0 && (
                  <tr className="bg-github-bg-secondary">
                    <td colSpan={4} className="p-0 border-t border-github-border">
                      {rowThreads.map((thread) => (
                        <div
                          key={thread.id}
                          className={`flex ${HALF_ROW_CLASS[thread.side ?? (row.new ? 'new' : 'old')]}`}
                        >
                          <div className="w-1/2">
                            <div className="m-2 mx-3">
                              <CommentThreadCard thread={thread} {...threadProps} />
                            </div>
                          </div>
                        </div>
                      ))}
                    </td>
                  </tr>
                )}

                {commentRange && commentRange.end === row[commentRange.side]?.lineNumber && (
                  <tr className="bg-github-bg-secondary">
                    <td colSpan={4} className="p-0">
                      <div className={`flex ${HALF_ROW_CLASS[commentRange.side]}`}>
                        <div className="w-1/2">
                          <CommentForm {...formProps} syntaxTheme={syntaxTheme} />
                        </div>
                      </div>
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
