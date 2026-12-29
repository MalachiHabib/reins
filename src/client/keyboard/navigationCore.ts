import type { DiffFile } from '@/types/diff';
import { fixSide } from '@/client/keyboard/lineHelpers';
import type { CursorPosition } from '@/client/keyboard/types';

export const BEFORE_FIRST_LINE: CursorPosition = {
  fileIndex: 0,
  chunkIndex: 0,
  lineIndex: -1,
  side: 'right',
};

function isSameLine(current: CursorPosition, start: CursorPosition): boolean {
  return (
    current.fileIndex === start.fileIndex &&
    current.chunkIndex === start.chunkIndex &&
    current.lineIndex === start.lineIndex
  );
}

function nextLine(pos: CursorPosition, files: DiffFile[]): CursorPosition | null {
  let { fileIndex, chunkIndex, lineIndex } = pos;
  let wrappedCount = 0;
  lineIndex++;

  while (wrappedCount < files.length) {
    if (files[fileIndex]?.chunks[chunkIndex]?.lines[lineIndex]) {
      return { ...pos, fileIndex, chunkIndex, lineIndex };
    }

    chunkIndex++;
    lineIndex = 0;
    if (files[fileIndex]?.chunks[chunkIndex]) continue;

    fileIndex++;
    chunkIndex = 0;
    if (fileIndex >= files.length) {
      fileIndex = 0;
      wrappedCount++;
    }
  }

  return null;
}

function previousLine(pos: CursorPosition, files: DiffFile[]): CursorPosition | null {
  let { fileIndex, chunkIndex, lineIndex } = pos;
  let wrappedCount = 0;
  lineIndex--;

  while (wrappedCount < files.length) {
    if (lineIndex < 0) {
      chunkIndex--;
      if (chunkIndex < 0) {
        fileIndex--;
        if (fileIndex < 0) {
          fileIndex = files.length - 1;
          wrappedCount++;
        }
        chunkIndex = (files[fileIndex]?.chunks.length ?? 0) - 1;
      }
      lineIndex = (files[fileIndex]?.chunks[chunkIndex]?.lines.length ?? 0) - 1;
    }

    if (lineIndex < 0) continue;
    if (files[fileIndex]?.chunks[chunkIndex]?.lines[lineIndex]) {
      return { ...pos, fileIndex, chunkIndex, lineIndex };
    }
    lineIndex--;
  }

  return null;
}

type Search = {
  start: CursorPosition;
  direction: 'next' | 'prev';
  filter: (position: CursorPosition) => boolean;
  files: DiffFile[];
};

export function findNextMatchingPosition({
  start,
  direction,
  filter,
  files,
}: Search): CursorPosition | null {
  const step = direction === 'next' ? nextLine : previousLine;
  let first: CursorPosition | null = null;

  for (let current = step(start, files); current; current = step(current, files)) {
    if (first && (isSameLine(current, start) || isSameLine(current, first))) return null;
    first ??= current;
    if (filter(current)) return fixSide(current, files);
  }
  return null;
}
