import { Fragment, useMemo, useState, type MouseEvent, type ReactElement } from 'react';

import { CommentButton } from '@/client/comments/CommentButton';
import { CommentForm } from '@/client/comments/CommentForm';
import { CommentThreadCard } from '@/client/comments/CommentThreadCard';
import { threadsOnLine, useLineCommenting } from '@/client/comments/useLineCommenting';
import type { ChunkProps } from '@/client/diff/diffChunkProps';
import { lineColor, LINE_NUMBER_CLASS } from '@/client/diff/lineStyles';
import { LineText } from '@/client/diff/LineText';
import { type Half, toSideBySideLines, type SideBySideLine } from '@/client/diff/sideBySideLines';
import { useFileLevelTokensLookup } from '@/client/syntax/FileLevelTokensContext';
import type { CommentThread } from '@/client/types';
import type { DiffLine, DiffSide, LineSelection } from '@/types/diff';

const CURSOR_SIDE = { old: 'left', new: 'right' } as const;
const HALF_ROW_CLASS = { old: 'justify-start', new: 'justify-end' };

type Place = LineSelection & { index: number };
type LineRange = { side: DiffSide; start: number; end: number };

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

  function handleRowClick(event: MouseEvent, row: SideBySideLine): void {
    if (event.shiftKey) {
      event.preventDefault();
    }
    if (dragRange) {
      return;
    }

    const place = placeUnder(event.target, row);
    if (place === null) {
      return;
    }

    const selection = { side: place.side, lineNumber: place.lineNumber };
    if (event.shiftKey) {
      openRangeComment(selection);
      return;
    }
    setSelectionAnchor(selection);
    onLineClick?.(fileIndex, chunkIndex, place.index, CURSOR_SIDE[place.side]);
  }

  function handleMouseMove(event: MouseEvent, row: SideBySideLine): void {
    const place = placeUnder(event.target, row);
    if (place !== null) {
      hoverLine({ side: place.side, lineNumber: place.lineNumber });
    }

    const draggedOver = dragRange && row[dragRange.side];
    if (draggedOver) {
      dragTo(draggedOver.lineNumber);
    }
  }

  function hoverLine(line: LineSelection): void {
    setHoveredLine((prev) => {
      if (prev !== null && prev.side === line.side && prev.lineNumber === line.lineNumber) {
        return prev;
      }
      return line;
    });
  }

  function handleMouseLeave(): void {
    setHoveredLine(null);
  }

  function selectionClass(side: DiffSide, lineNumber: number | undefined): string {
    if (dragRange && isWithin(dragRange, side, lineNumber)) {
      const first = lineNumber === dragRange.start ? ' after:border-t-2' : '';
      const last = lineNumber === dragRange.end ? ' after:border-b-2' : '';
      return `after:bg-blue-100 after:absolute after:inset-0 after:opacity-30 after:border-l-4 after:border-blue-500 after:pointer-events-none${first}${last}`;
    }
    if (isWithin(commentRange, side, lineNumber)) {
      return 'after:bg-diff-selected-bg after:absolute after:inset-0 after:border-l-5 after:border-l-diff-selected-border after:pointer-events-none';
    }
    return '';
  }

  function textProps(row: SideBySideLine, side: DiffSide) {
    if (side === 'old') {
      return {
        lineNumber: row.old?.line.oldLineNumber,
        getTokens: getOldTokens,
        segments: row.wordLevelDiff?.oldSegments,
      };
    }
    return {
      lineNumber: row.new?.line.newLineNumber,
      getTokens: getNewTokens,
      segments: row.wordLevelDiff?.newSegments,
    };
  }

  function isAtCursor(half: Half, side: DiffSide): boolean {
    return (
      cursor !== null &&
      cursor.side === CURSOR_SIDE[side] &&
      cursor.chunkIndex === chunkIndex &&
      cursor.lineIndex === half.index
    );
  }

  function renderHalf(row: SideBySideLine, side: DiffSide): ReactElement {
    const half = row[side];
    const borderClass = side === 'old' ? 'border-r border-github-border' : '';
    if (half === undefined) {
      return (
        <>
          <td data-side={side} className={`${LINE_NUMBER_CLASS} overflow-visible`}>
            <span className="relative" />
          </td>
          <td
            data-side={side}
            className={`w-1/2 p-0 align-top relative ${borderClass} bg-github-bg-secondary`}
          />
        </>
      );
    }

    const lineNumber = half.lineNumber;
    const isHovered = hoveredLine?.side === side && hoveredLine.lineNumber === lineNumber;
    const cursorClass = isAtCursor(half, side) ? 'keyboard-cursor' : '';
    const lineClass = `${lineColor(half.line)} ${selectionClass(side, lineNumber)}`;

    function handleCommentMouseDown(event: MouseEvent<HTMLButtonElement>): void {
      handleCommentButtonMouseDown(event, { side, lineNumber });
    }

    return (
      <>
        <td
          id={`file-${fileIndex}-chunk-${chunkIndex}-line-${half.index}-${CURSOR_SIDE[side]}`}
          data-side={side}
          className={`${LINE_NUMBER_CLASS} overflow-visible ${cursorClass}`}
        >
          <span className="relative">{lineNumber}</span>
          {isHovered && <CommentButton onMouseDown={handleCommentMouseDown} />}
        </td>
        <td
          data-side={side}
          className={`w-1/2 p-0 align-top relative ${borderClass} ${lineClass} ${cursorClass}`}
        >
          <div className="flex items-center relative min-h-[20px] px-3">
            <LineText
              {...textProps(row, side)}
              content={half.line.content}
              className="flex-1"
              syntaxTheme={syntaxTheme}
              filename={filename}
            />
          </div>
        </td>
      </>
    );
  }

  return (
    <div className="bg-github-bg-primary overflow-hidden">
      <table className="w-full table-fixed border-collapse font-mono text-sm leading-5">
        <tbody>
          {rows.map((row, rowIndex) => {
            const rowThreads = threadsOnRow(threads, row);

            return (
              <Fragment key={rowIndex}>
                <tr
                  data-diff-line-row="true"
                  data-new-line={row.new?.lineNumber}
                  className="group cursor-pointer"
                  onClick={(event) => handleRowClick(event, row)}
                  onMouseEnter={(event) => handleMouseMove(event, row)}
                  onMouseMove={(event) => handleMouseMove(event, row)}
                  onMouseLeave={handleMouseLeave}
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
                          className={`flex ${HALF_ROW_CLASS[sideOfThread(thread, row)]}`}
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

function placeOf(line: DiffLine): LineSelection | null {
  if (line.type === 'delete' || !line.newLineNumber) {
    return null;
  }
  return { side: 'new', lineNumber: line.newLineNumber };
}

function placeUnder(target: EventTarget, row: SideBySideLine): Place | null {
  if (!(target instanceof HTMLElement)) {
    return null;
  }
  const cell = target.closest<HTMLElement>('[data-side]');
  if (cell === null) {
    return null;
  }

  const side = cell.dataset.side === 'old' ? 'old' : 'new';
  const half = row[side];
  if (half === undefined) {
    return null;
  }
  return { side, lineNumber: half.lineNumber, index: half.index };
}

function isWithin(
  range: LineRange | null,
  side: DiffSide,
  lineNumber: number | undefined,
): boolean {
  if (range === null || range.side !== side || lineNumber === undefined) {
    return false;
  }
  return lineNumber >= range.start && lineNumber <= range.end;
}

function threadsOnRow(threads: CommentThread[], row: SideBySideLine): CommentThread[] {
  const oldThreads = row.old ? threadsOnLine(threads, row.old.lineNumber, 'old') : [];
  const newThreads = row.new ? threadsOnLine(threads, row.new.lineNumber, 'new') : [];
  return [...oldThreads, ...newThreads];
}

function sideOfThread(thread: CommentThread, row: SideBySideLine): DiffSide {
  if (thread.side !== undefined) {
    return thread.side;
  }
  if (row.new !== undefined) {
    return 'new';
  }
  return 'old';
}
