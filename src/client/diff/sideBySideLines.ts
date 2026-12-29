import type { DiffChunk, DiffLine } from '@/types/diff';

import {
  computeWordLevelDiff,
  shouldComputeWordDiff,
  type WordLevelDiffResult,
} from '@/client/diff/wordLevelDiff';

export type SideBySideLine = {
  oldLine?: DiffLine;
  newLine?: DiffLine;
  oldLineNumber?: number;
  newLineNumber?: number;
  oldLineOriginalIndex?: number;
  newLineOriginalIndex?: number;
  wordLevelDiff?: WordLevelDiffResult;
};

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

function pairChangeRun(
  run: ReturnType<typeof changeRunAt>,
  start: { index: number; oldLine: number; newLine: number },
): SideBySideLine[] {
  const length = Math.max(run.deleted.length, run.added.length);
  return Array.from({ length }, (_, k) => {
    const oldLine = run.deleted[k];
    const newLine = run.added[k];
    return {
      oldLine,
      newLine,
      oldLineNumber: oldLine && (oldLine.oldLineNumber ?? start.oldLine + k),
      newLineNumber: newLine && (newLine.newLineNumber ?? start.newLine + k),
      oldLineOriginalIndex: oldLine && start.index + k,
      newLineOriginalIndex: newLine && run.addStart + k,
      wordLevelDiff: wordDiffOf(oldLine, newLine),
    };
  });
}

export function toSideBySideLines({ lines, oldStart, newStart }: DiffChunk): SideBySideLine[] {
  const result: SideBySideLine[] = [];
  let oldLineNum = oldStart;
  let newLineNum = newStart;

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line?.type === 'delete') {
      const run = changeRunAt(lines, i);
      const start = { index: i, oldLine: oldLineNum, newLine: newLineNum };
      for (const pair of pairChangeRun(run, start)) result.push(pair);
      oldLineNum += run.deleted.length;
      newLineNum += run.added.length;
      i = run.end;
      continue;
    }

    if (line?.type === 'normal') {
      result.push({
        oldLine: line,
        newLine: { ...line },
        oldLineNumber: line.oldLineNumber ?? oldLineNum,
        newLineNumber: line.newLineNumber ?? newLineNum,
        oldLineOriginalIndex: i,
        newLineOriginalIndex: i,
      });
      oldLineNum++;
      newLineNum++;
    } else if (line?.type === 'add') {
      result.push({
        newLine: line,
        newLineNumber: line.newLineNumber ?? newLineNum,
        newLineOriginalIndex: i,
      });
      newLineNum++;
    }
    i++;
  }

  return result;
}
