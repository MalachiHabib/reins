import { lineSpan } from '@/utils/lineSpan';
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

export function findCommentPosition(
  { file: path, line, side }: CommentThread,
  files: DiffFile[],
): CursorPosition | null {
  const fileIndex = files.findIndex((file) => file.path === path);
  const chunks = files[fileIndex]?.chunks ?? [];
  const wanted = lineSpan(line)[1];

  for (const wantedSide of [side, 'new', 'old'] as const) {
    for (const [chunkIndex, { lines }] of chunks.entries()) {
      const lineIndex = lines.findIndex((each) => lineNumberOn(each, wantedSide) === wanted);
      const found = lines[lineIndex];
      if (found) return { fileIndex, chunkIndex, lineIndex, side: cursorSide(found, wantedSide) };
    }
  }
  return null;
}
