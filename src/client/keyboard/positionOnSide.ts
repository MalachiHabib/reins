import type { DiffFile } from '@/types/diff';
import { hasContentOnSide } from '@/client/keyboard/lineHelpers';
import type { CursorPosition } from '@/client/keyboard/types';

type Side = CursorPosition['side'];

function pairedChange(cursor: CursorPosition, side: Side, files: DiffFile[]) {
  const lines = files[cursor.fileIndex]?.chunks[cursor.chunkIndex]?.lines;
  const [from, to, offset] =
    side === 'left' ? (['add', 'delete', -1] as const) : (['delete', 'add', 1] as const);
  const lineIndex = cursor.lineIndex + offset;
  const isPaired = lines?.[cursor.lineIndex]?.type === from && lines[lineIndex]?.type === to;
  return isPaired ? { ...cursor, side, lineIndex } : undefined;
}

function nearestFirst(cursor: CursorPosition, side: Side, file: DiffFile): CursorPosition[] {
  const positions = file.chunks.map(({ lines }, chunkIndex) =>
    lines.map((_, lineIndex) => ({ ...cursor, side, chunkIndex, lineIndex })),
  );
  const { chunkIndex, lineIndex } = cursor;
  const own = positions[chunkIndex] ?? [];
  return [
    ...own.slice(lineIndex + 1),
    ...own.slice(0, Math.max(0, lineIndex)).toReversed(),
    ...positions.slice(chunkIndex + 1).flat(),
    ...positions.slice(0, chunkIndex).flat().toReversed(),
  ];
}

export function positionOnSide(
  cursor: CursorPosition,
  side: Side,
  files: DiffFile[],
): CursorPosition | null {
  const paired = pairedChange(cursor, side, files);
  if (paired) {
    return paired;
  }

  const sameLine = { ...cursor, side };
  if (hasContentOnSide(sameLine, files)) {
    return sameLine;
  }

  const file = files[cursor.fileIndex];
  if (!file) {
    return null;
  }
  const nearest = nearestFirst(cursor, side, file).find((at) => hasContentOnSide(at, files));
  return nearest ?? sameLine;
}
