import type { DiffChunk, DiffFile, FileChange } from '@/types/diff';

export function changedLines(files: DiffFile[]): FileChange[] {
  return files
    .filter(({ status }) => status !== 'deleted')
    .map(({ path, chunks, additions, deletions }) => ({
      path,
      ranges: chunks.flatMap(changedRanges),
      added: additions,
      removed: deletions,
    }))
    .filter(({ ranges }) => ranges.length > 0);
}

function changedRanges({ newStart, lines }: DiffChunk): FileChange['ranges'] {
  const ranges: FileChange['ranges'] = [];
  let newLine = newStart;
  let runStart: number | undefined;

  const closeRun = () => {
    if (runStart !== undefined) {
      ranges.push({ start: runStart, end: Math.max(runStart, newLine - 1) });
    }
    runStart = undefined;
  };

  for (const { type } of lines) {
    if (type === 'normal') {
      closeRun();
    } else {
      runStart ??= newLine;
    }
    if (type !== 'delete') {
      newLine += 1;
    }
  }
  closeRun();
  return ranges;
}
