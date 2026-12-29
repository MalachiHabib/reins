export type DiffFile = {
  path: string;
  oldPath?: string;
  status: 'modified' | 'added' | 'deleted' | 'renamed';
  additions: number;
  deletions: number;
  chunks: DiffChunk[];
  isGenerated?: boolean;
};

export type DiffChunk = {
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
};

export type DiffLine = {
  type: 'add' | 'delete' | 'normal';
  content: string;
  oldLineNumber?: number;
  newLineNumber?: number;
};

export type FileChange = {
  path: string;
  ranges: { start: number; end: number }[];
  added: number;
  removed: number;
};

export type DiffViewMode = 'split' | 'unified';
export type CodeView = 'diff' | 'file';
export type DiffSide = 'old' | 'new';

export type BaseMode = 'direct' | 'merge-base';

export type DiffSelection = {
  baseCommitish: string;
  targetCommitish: string;
  baseMode?: BaseMode;
};

export type DiffResponse = {
  codeVersion?: number;
  commit: string;
  files: DiffFile[];
  ignoreWhitespace?: boolean;
  isEmpty?: boolean;
  baseCommitish?: string;
  targetCommitish?: string;
  requestedBaseCommitish?: string;
  requestedTargetCommitish?: string;
  requestedBaseMode?: BaseMode;
  clearComments?: boolean;
  repositoryId?: string;
  title?: string;
  description?: string;
  repoName?: string;
  branch?: string;
  hue?: number;
  widgets?: ReviewWidget[];
  view?: CodeView;
};

export type ReviewWidget = {
  type: string;
  title?: string;
  source: string;
  file?: { path: string; content: string };
};

export type GeneratedStatusResponse = {
  path: string;
  ref: string;
  isGenerated: boolean;
  source: 'path' | 'content';
};

export type LineNumber = number | [number, number];

export type LineSelection = {
  side: DiffSide;
  lineNumber: number;
};

export type ViewedFileRecord = {
  filePath: string;
  viewedAt: string;
  diffContentHash: string;
};

export type ViewedHashIndexEntry = {
  filePath: string;
  diffContentHash: string;
  hashVersion: 1;
  viewedAt: string;
};

export type ViewedHashIndex = {
  version: 1;
  lastModifiedAt: string;
  entries: ViewedHashIndexEntry[];
};

export type DiffContextStorage = {
  version: 2;
  baseCommitish: string;
  targetCommitish: string;
  baseMode?: BaseMode;
  createdAt: string;
  lastModifiedAt: string;

  viewedFiles: ViewedFileRecord[];
};

export type ExpandedLinesState = {
  [filePath: string]: FileExpandedState;
};

export type FileExpandedState = {
  oldContent?: string[];
  newContent?: string[];
  expandedRanges: ExpandedRange[];
  oldTotalLines?: number;
  newTotalLines?: number;
};

export type ExpandedRange = {
  chunkIndex: number;
  direction: 'up' | 'down';
  count: number;
};

export type ExpandedLine = {
  isExpanded?: boolean;
} & DiffLine;
