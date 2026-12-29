import { memo, type MouseEvent } from 'react';

import { CommentButton } from '@/client/comments/CommentButton';
import { DiffCodeLine } from '@/client/diff/DiffCodeLine';
import { lineColor, LINE_NUMBER_CLASS } from '@/client/diff/lineStyles';
import type { DiffSegment } from '@/client/diff/wordLevelDiff';
import type { AppearanceSettings } from '@/client/settings/appearanceSettings';
import type { ExpandedLine } from '@/types/diff';

type DiffLineRowProps = {
  line: ExpandedLine;
  lineId: string;
  leftAnchorId?: string;
  isCurrentLine: boolean;
  isHovered: boolean;
  selectionClass: string;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onMouseMove: () => void;
  onCommentButtonMouseDown: (event: MouseEvent<HTMLButtonElement>) => void;
  onClick: (event: MouseEvent<HTMLTableRowElement>) => void;
  syntaxTheme?: AppearanceSettings['syntaxTheme'];
  filename?: string;
  diffSegments?: DiffSegment[];
  isWholeFile: boolean;
};

export const DiffLineRow = memo(function DiffLineRow({
  line,
  lineId,
  leftAnchorId,
  isCurrentLine,
  isHovered,
  selectionClass,
  onCommentButtonMouseDown,
  syntaxTheme,
  filename,
  diffSegments,
  isWholeFile,
  ...rowEvents
}: DiffLineRowProps) {
  return (
    <tr
      id={lineId}
      data-diff-line-row="true"
      data-new-line={line.newLineNumber}
      className={`group ${lineColor(line)} relative ${selectionClass} ${isCurrentLine ? 'keyboard-cursor' : ''} cursor-pointer`}
      {...rowEvents}
    >
      {!isWholeFile && <td className={LINE_NUMBER_CLASS}>{line.oldLineNumber}</td>}
      <td className={`${LINE_NUMBER_CLASS} overflow-visible`}>
        {leftAnchorId && (
          <span id={leftAnchorId} className="absolute inset-0 pointer-events-none" />
        )}
        <span className="relative">{line.newLineNumber}</span>
        {isHovered && <CommentButton onMouseDown={onCommentButtonMouseDown} />}
      </td>
      <td className="p-0 w-full relative align-top">
        <DiffCodeLine
          line={line}
          syntaxTheme={syntaxTheme}
          filename={filename}
          diffSegments={diffSegments}
          hidePrefix={isWholeFile}
        />
      </td>
    </tr>
  );
});
