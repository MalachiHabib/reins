import type { ComponentType } from 'react';

import type { AddLineComment, CursorProps, ThreadProps } from '@/client/diff/diffChunkProps';
import type { MergedChunk } from '@/client/diff/useExpandedLines';
import type { CommentThread } from '@/client/types';
import type { DiffFile, DiffViewMode } from '@/types/diff';

export type FileProps = ThreadProps &
  CursorProps & {
    file: DiffFile;
    threads: CommentThread[];
    diffMode: DiffViewMode;
    baseCommitish?: string;
    targetCommitish?: string;
    mergedChunks: MergedChunk[];
    isExpandLoading: boolean;
    expandAllBetweenChunks: (
      file: DiffFile,
      chunkIndex: number,
      hiddenLines: number,
    ) => Promise<void>;
  };

export type ExpandLines = (
  file: DiffFile,
  chunkIndex: number,
  direction: 'up' | 'down',
  count?: number,
) => Promise<void>;

export type DiffViewerBodyProps = FileProps & {
  expandHiddenLines: ExpandLines;
  isWholeFile?: boolean;
  onAddComment: AddLineComment;
};

export type DiffViewerRegistration = {
  id: string;
  match: (file: DiffFile) => boolean;
  Component: ComponentType<DiffViewerBodyProps>;
  canExpandHiddenLines?: (file: DiffFile) => boolean;
};
