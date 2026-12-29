import type { LineNumber } from '@/types/diff';

export const lineSpan = (line: LineNumber): [first: number, last: number] =>
  Array.isArray(line) ? line : [line, line];
