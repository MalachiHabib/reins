import type { DiffFile, DiffViewMode } from '@/types/diff';
import type { CursorPosition } from '@/client/keyboard/types';

export const lineAt = ({ fileIndex, chunkIndex, lineIndex }: CursorPosition, files: DiffFile[]) =>
  files[fileIndex]?.chunks[chunkIndex]?.lines[lineIndex];

export function getElementId(position: CursorPosition, viewMode: DiffViewMode): string {
  const baseId = `file-${position.fileIndex}-chunk-${position.chunkIndex}-line-${position.lineIndex}`;
  return viewMode === 'split' ? `${baseId}-${position.side}` : baseId;
}

export function hasContentOnSide(position: CursorPosition, files: DiffFile[]): boolean {
  const type = lineAt(position, files)?.type;
  return type === 'normal' || type === (position.side === 'left' ? 'delete' : 'add');
}

export function fixSide(position: CursorPosition, files: DiffFile[]): CursorPosition {
  if (hasContentOnSide(position, files)) return position;
  return { ...position, side: position.side === 'left' ? 'right' : 'left' };
}
