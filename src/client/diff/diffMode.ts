import type { DiffViewMode } from '@/types/diff';

export const DEFAULT_DIFF_VIEW_MODE: DiffViewMode = 'unified';

export function normalizeDiffViewMode(mode?: string | null): DiffViewMode {
  if (mode === 'split' || mode === 'side-by-side') {
    return 'split';
  }
  if (mode === 'unified' || mode === 'inline') {
    return 'unified';
  }
  return DEFAULT_DIFF_VIEW_MODE;
}
