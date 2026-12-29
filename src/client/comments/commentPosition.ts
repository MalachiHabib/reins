import { lineSpan } from '@/utils/lineSpan';
import type { CommentThread } from '@/client/types';
import type { DiffFile, DiffLine, DiffSide } from '@/types/diff';
import type { CursorPosition } from '@/client/keyboard/types';

type SearchedFile = { file: DiffFile; fileIndex: number; lineNumber: number };

export function findCommentPosition(
  thread: CommentThread,
  files: DiffFile[],
): CursorPosition | null {
  const fileIndex = files.findIndex((file) => file.path === thread.file);
  const file = files[fileIndex];
  if (file === undefined) {
    return null;
  }

  const searched = { file, fileIndex, lineNumber: lineSpan(thread.line)[1] };
  const sides = [thread.side, 'new', 'old'] as const;
  for (const side of sides) {
    const position = findOnSide(searched, side);
    if (position !== null) {
      return position;
    }
  }
  return null;
}

function findOnSide(searched: SearchedFile, side: DiffSide | undefined): CursorPosition | null {
  for (const [chunkIndex, chunk] of searched.file.chunks.entries()) {
    const lineIndex = chunk.lines.findIndex(
      (line) => lineNumberOn(line, side) === searched.lineNumber,
    );
    const line = chunk.lines[lineIndex];
    if (line !== undefined) {
      return {
        fileIndex: searched.fileIndex,
        chunkIndex,
        lineIndex,
        side: cursorSide(line, side),
      };
    }
  }
  return null;
}

function lineNumberOn(line: DiffLine, side: DiffSide | undefined): number | undefined {
  if (side === 'old') {
    return line.oldLineNumber;
  }
  if (side === 'new') {
    return line.newLineNumber;
  }
  return line.newLineNumber ?? line.oldLineNumber;
}

function cursorSide(line: DiffLine, side: DiffSide | undefined): CursorPosition['side'] {
  if (side === 'old') {
    return 'left';
  }
  if (side === 'new') {
    return 'right';
  }
  return line.newLineNumber ? 'right' : 'left';
}
