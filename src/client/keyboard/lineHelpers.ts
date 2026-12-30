import type { DiffFile, DiffLine, DiffViewMode } from '@/types/diff';
import type { CursorPosition } from '@/client/keyboard/types';

const CHANGE_ON_SIDE = { left: 'delete', right: 'add' } as const;
const OTHER_SIDE = { left: 'right', right: 'left' } as const;

export function lineAt(position: CursorPosition, files: DiffFile[]): DiffLine | undefined {
  const file = files[position.fileIndex];
  return file?.chunks[position.chunkIndex]?.lines[position.lineIndex];
}

export function getElementId(position: CursorPosition, viewMode: DiffViewMode): string {
  const baseId = `file-${position.fileIndex}-chunk-${position.chunkIndex}-line-${position.lineIndex}`;
  if (viewMode === 'split') {
    return `${baseId}-${position.side}`;
  }
  return baseId;
}

export function hasContentOnSide(position: CursorPosition, files: DiffFile[]): boolean {
  const line = lineAt(position, files);
  if (line === undefined) {
    return false;
  }
  return line.type === 'normal' || line.type === CHANGE_ON_SIDE[position.side];
}

export function fixSide(position: CursorPosition, files: DiffFile[]): CursorPosition {
  if (hasContentOnSide(position, files)) {
    return position;
  }
  return { ...position, side: OTHER_SIDE[position.side] };
}
