import type { CommentThread } from '@/client/types';
import type { DiffFile, DiffLine, DiffSide } from '@/types/diff';
import type { CursorPosition } from '@/client/keyboard/types';

function lineNumberOn(line: DiffLine, side: DiffSide | undefined): number | undefined {
  if (side === 'old') return line.oldLineNumber;
  if (side === 'new') return line.newLineNumber;
  return line.newLineNumber ?? line.oldLineNumber;
}

function cursorSide(line: DiffLine, side: DiffSide | undefined): CursorPosition['side'] {
  if (side) return side === 'old' ? 'left' : 'right';
  return line.newLineNumber ? 'right' : 'left';
}

function findLinePosition(
  file: DiffFile,
  fileIndex: number,
  targetLineNumber: number,
  targetSide?: DiffSide,
): CursorPosition | null {
  for (let chunkIndex = 0; chunkIndex < file.chunks.length; chunkIndex++) {
    const chunk = file.chunks[chunkIndex];
    if (!chunk) continue;

    for (let lineIndex = 0; lineIndex < chunk.lines.length; lineIndex++) {
      const line = chunk.lines[lineIndex];
      if (!line) continue;

      if (lineNumberOn(line, targetSide) === targetLineNumber) {
        return {
          fileIndex,
          chunkIndex,
          lineIndex,
          side: cursorSide(line, targetSide),
        };
      }
    }
  }
  return null;
}

export function findCommentPosition(
  commentThread: CommentThread,
  files: DiffFile[],
): CursorPosition | null {
  const fileIndex = files.findIndex((f) => f.path === commentThread.file);
  if (fileIndex === -1) return null;

  const file = files[fileIndex];
  if (!file) return null;

  const targetLineNumber = Array.isArray(commentThread.line)
    ? commentThread.line[1]
    : commentThread.line;
  const targetSide = commentThread.side;

  return (
    findLinePosition(file, fileIndex, targetLineNumber, targetSide) ??
    findLinePosition(file, fileIndex, targetLineNumber, 'new') ??
    findLinePosition(file, fileIndex, targetLineNumber, 'old')
  );
}
