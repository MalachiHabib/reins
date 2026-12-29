import type { CommentPlace } from '@/review/model';
import type { DiffFile } from '@/types/diff';

export type FileLineIndex = {
  old: Map<number, string>;
  new: Map<number, string>;
};

const trimEnd = (line: string) => line.replace(/[ \t]+$/, '');

export function buildFileLineIndex(file: DiffFile): FileLineIndex {
  const index: FileLineIndex = { old: new Map(), new: new Map() };
  for (const { content, oldLineNumber, newLineNumber } of file.chunks.flatMap(
    (chunk) => chunk.lines,
  )) {
    if (oldLineNumber !== undefined) index.old.set(oldLineNumber, content);
    if (newLineNumber !== undefined) index.new.set(newLineNumber, content);
  }
  return index;
}

export function isOutdated(
  { side, start, end }: CommentPlace,
  code: string | undefined,
  index: FileLineIndex | undefined,
): boolean {
  if (code === undefined) return false;
  if (!index) return true;

  const written = code.replaceAll('\r\n', '\n').split('\n');
  for (let i = 0; i <= end - start; i++) {
    const current = index[side].get(start + i);
    if (current !== undefined && trimEnd(current) !== trimEnd(written[i] ?? '')) return true;
  }
  return false;
}
