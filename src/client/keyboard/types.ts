import type { DiffFile, DiffSide, DiffViewMode, LineNumber } from '@/types/diff';

export type CursorPosition = {
  fileIndex: number;
  chunkIndex: number;
  lineIndex: number;
  side: 'left' | 'right';
};

export type CommentNavigationItem = {
  file: string;
  line: LineNumber;
  side?: DiffSide;
};

export type UseKeyboardNavigationProps = {
  files: DiffFile[];
  comments: CommentNavigationItem[];
  viewMode?: DiffViewMode;
  reviewedFiles: Set<string>;
  onToggleReviewed: (filePath: string) => void;
  onToggleWholeFile?: (filePath: string) => void;
  onCreateComment?: () => void;
  onLook?: (file: string, line: number) => void;
  onRefresh?: () => void;
  getHoveredFileIndex?: () => number | null;
  enabled?: boolean;
  isShowingFiles?: boolean;
  bracketsStepFiles?: boolean;
};
