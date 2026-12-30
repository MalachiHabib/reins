import type { DiffLine, ExpandedLine } from '@/types/diff';

export const LINE_NUMBER_CLASS =
  'w-[var(--line-number-width)] min-w-[var(--line-number-width)] max-w-[var(--line-number-width)] px-2 text-right text-github-text-muted bg-github-bg-secondary border-r border-github-border select-none align-top relative';

const COLOR_BY_TYPE: Record<DiffLine['type'], string> = {
  add: 'bg-diff-addition-bg',
  delete: 'bg-diff-deletion-bg',
  normal: 'bg-transparent',
};

export function lineColor(line: ExpandedLine): string {
  if (line.isExpanded) {
    return 'bg-github-bg-tertiary/80';
  }
  return COLOR_BY_TYPE[line.type];
}
