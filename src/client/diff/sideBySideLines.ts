import type { DiffChunk, DiffLine } from '@/types/diff';

import {
  computeWordLevelDiff,
  shouldComputeWordDiff,
  type WordLevelDiffResult,
} from '@/client/diff/wordLevelDiff';

export type Half = { line: DiffLine; lineNumber: number; index: number };

export type SideBySideLine = { old?: Half; new?: Half; wordLevelDiff?: WordLevelDiffResult };

type ChangeRun = { deleted: DiffLine[]; added: DiffLine[]; addStart: number; end: number };

export function toSideBySideLines(chunk: DiffChunk): SideBySideLine[] {
  const lines = chunk.lines;
  const rows: SideBySideLine[] = [];
  let nextOld = chunk.oldStart;
  let nextNew = chunk.newStart;

  function oldHalf(line: DiffLine, index: number): Half {
    const lineNumber = line.oldLineNumber ?? nextOld;
    nextOld++;
    return { line, lineNumber, index };
  }

  function newHalf(line: DiffLine, index: number): Half {
    const lineNumber = line.newLineNumber ?? nextNew;
    nextNew++;
    return { line, lineNumber, index };
  }

  function addChangedRows(run: ChangeRun, start: number): void {
    const rowCount = Math.max(run.deleted.length, run.added.length);
    for (let row = 0; row < rowCount; row++) {
      const oldLine = run.deleted[row];
      const newLine = run.added[row];
      rows.push({
        old: oldLine && oldHalf(oldLine, start + row),
        new: newLine && newHalf(newLine, run.addStart + row),
        wordLevelDiff: wordDiffOf(oldLine, newLine),
      });
    }
  }

  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (line?.type === 'normal') {
      rows.push({ old: oldHalf(line, index), new: newHalf(line, index) });
      index++;
      continue;
    }

    const run = changeRunAt(lines, index);
    addChangedRows(run, index);
    index = run.end;
  }
  return rows;
}

export function changeRunAt(lines: DiffLine[], start: number): ChangeRun {
  const addStart = endOfRun(lines, start, 'delete');
  const end = endOfRun(lines, addStart, 'add');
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
  if (deleted === undefined || added === undefined) {
    return undefined;
  }
  if (shouldComputeWordDiff(deleted.content, added.content)) {
    return computeWordLevelDiff(deleted.content, added.content);
  }
  return undefined;
}

function endOfRun(lines: DiffLine[], start: number, type: DiffLine['type']): number {
  let end = start;
  while (lines[end]?.type === type) {
    end++;
  }
  return end;
}
