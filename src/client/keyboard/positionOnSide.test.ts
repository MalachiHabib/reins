import { describe, expect, it } from 'vitest';

import type { DiffChunk, DiffFile, DiffLine } from '@/types/diff';
import { positionOnSide } from '@/client/keyboard/positionOnSide';

const chunk = (...types: DiffLine['type'][]): DiffChunk => ({
  header: '@@',
  oldStart: 1,
  oldLines: 1,
  newStart: 1,
  newLines: 1,
  lines: types.map((type) => ({ type, content: type })),
});
const file = (...chunks: DiffChunk[]): DiffFile => ({
  path: 'a.ts',
  status: 'modified',
  additions: 0,
  deletions: 0,
  chunks,
});
const at = (chunkIndex: number, lineIndex: number, side: 'left' | 'right') => ({
  fileIndex: 0,
  chunkIndex,
  lineIndex,
  side,
});

describe('positionOnSide', () => {
  it('goes to the other half of a changed line', () => {
    const files = [file(chunk('delete', 'add'))];
    expect(positionOnSide(at(0, 1, 'right'), 'left', files)).toEqual(at(0, 0, 'left'));
    expect(positionOnSide(at(0, 0, 'left'), 'right', files)).toEqual(at(0, 1, 'right'));
  });

  it('stays on an unchanged line', () => {
    const files = [file(chunk('normal'))];
    expect(positionOnSide(at(0, 0, 'right'), 'left', files)).toEqual(at(0, 0, 'left'));
  });

  it('looks down its chunk, then up, then in later chunks, then in earlier ones', () => {
    const later = [file(chunk('normal', 'add', 'add', 'normal'))];
    expect(positionOnSide(at(0, 1, 'right'), 'left', later)).toEqual(at(0, 3, 'left'));
    const earlier = [file(chunk('normal', 'normal', 'add', 'add'), chunk('normal'))];
    expect(positionOnSide(at(0, 3, 'right'), 'left', earlier)).toEqual(at(0, 1, 'left'));
    const nextChunk = [file(chunk('normal'), chunk('add'), chunk('add', 'normal'))];
    expect(positionOnSide(at(1, 0, 'right'), 'left', nextChunk)).toEqual(at(2, 1, 'left'));
    const previousChunk = [file(chunk('normal'), chunk('normal', 'normal'), chunk('add'))];
    expect(positionOnSide(at(2, 0, 'right'), 'left', previousChunk)).toEqual(at(1, 1, 'left'));
  });

  it('keeps its line when the side has nothing, and gives up without a file', () => {
    expect(positionOnSide(at(0, 0, 'right'), 'left', [file(chunk('add'))])).toEqual(
      at(0, 0, 'left'),
    );
    expect(positionOnSide(at(0, 0, 'right'), 'left', [])).toBeNull();
  });
});
