import type { CommentPlace } from '@/review/model';
import type { DiffFile } from '@/types/diff';

export type FileLineIndex = {
  old: Map<number, string>;
  new: Map<number, string>;
};

export function buildFileLineIndex(file: DiffFile): FileLineIndex {
  const index: FileLineIndex = { old: new Map(), new: new Map() };
  const lines = file.chunks.flatMap((chunk) => chunk.lines);

  lines.forEach((line) => {
    if (line.oldLineNumber !== undefined) {
      index.old.set(line.oldLineNumber, line.content);
    }
    if (line.newLineNumber !== undefined) {
      index.new.set(line.newLineNumber, line.content);
    }
  });
  return index;
}

export function isOutdated(
  place: CommentPlace,
  code: string | undefined,
  index: FileLineIndex | undefined,
): boolean {
  if (code === undefined) {
    return false;
  }
  if (index === undefined) {
    return true;
  }

  const currentLines = index[place.side];
  const writtenLines = code.replaceAll('\r\n', '\n').split('\n');
  for (let line = place.start; line <= place.end; line++) {
    const current = currentLines.get(line);
    if (current === undefined) {
      continue;
    }

    const written = writtenLines[line - place.start] || '';
    if (trimEnd(current) !== trimEnd(written)) {
      return true;
    }
  }
  return false;
}

function trimEnd(line: string): string {
  return line.replace(/[ \t]+$/, '');
}
