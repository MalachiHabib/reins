import type { DiffChunk, DiffLine } from '@/types/diff';

import {
  computeWordLevelDiff,
  shouldComputeWordDiff,
  type WordLevelDiffResult,
} from '@/client/diff/wordLevelDiff';

type Half = { line: DiffLine; lineNumber: number; index: number };

export type SideBySideLine = { old?: Half; new?: Half; wordLevelDiff?: WordLevelDiffResult };

export function changeRunAt(lines: DiffLine[], start: number) {
  let addStart = start;
  while (lines[addStart]?.type === 'delete') addStart++;
  let end = addStart;
  while (lines[end]?.type === 'add') end++;
  return {
    deleted: lines.slice(start, addStart),
    added: lines.slice(addStart, end),
    addStart,
    end,
  };
}

export function wordDiffOf(
  deleted: DiffLine | undefined,
  added: DiffLine | undefined,
): WordLevelDiffResult | undefined {
  if (!deleted || !added) return undefined;
  if (!shouldComputeWordDiff(deleted.content, added.content)) return undefined;
  return computeWordLevelDiff(deleted.content, added.content);
}

export function toSideBySideLines({ lines, oldStart, newStart }: DiffChunk): SideBySideLine[] {
  const rows: SideBySideLine[] = [];
  let nextOld = oldStart;
  let nextNew = newStart;
  const oldHalf = (line: DiffLine, index: number): Half => {
    const lineNumber = line.oldLineNumber ?? nextOld;
    nextOld++;
    return { line, lineNumber, index };
  };
  const newHalf = (line: DiffLine, index: number): Half => {
    const lineNumber = line.newLineNumber ?? nextNew;
    nextNew++;
    return { line, lineNumber, index };
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line?.type === 'normal') {
      rows.push({ old: oldHalf(line, i), new: newHalf(line, i) });
      i++;
      continue;
    }
    const { deleted, added, addStart, end } = changeRunAt(lines, i);
    for (let k = 0; k < Math.max(deleted.length, added.length); k++) {
      const oldLine = deleted[k];
      const newLine = added[k];
      rows.push({
        old: oldLine && oldHalf(oldLine, i + k),
        new: newLine && newHalf(newLine, addStart + k),
        wordLevelDiff: wordDiffOf(oldLine, newLine),
      });
    }
    i = end;
  }
  return rows;
}
