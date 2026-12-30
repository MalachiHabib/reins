import type { LineNumber } from '@/types/diff';

export function lineSpan(line: LineNumber): [first: number, last: number] {
  if (Array.isArray(line)) {
    return line;
  }
  return [line, line];
}
