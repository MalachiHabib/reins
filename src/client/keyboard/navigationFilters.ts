import type { DiffFile, DiffLine, DiffSide, DiffViewMode } from '@/types/diff';
import { hasContentOnSide, lineAt } from '@/client/keyboard/lineHelpers';
import type { CommentNavigationItem, CursorPosition } from '@/client/keyboard/types';

type Options = {
  files: DiffFile[];
  comments: CommentNavigationItem[];
  viewMode: DiffViewMode;
  reviewedFiles: Set<string>;
};

const commentKey = (path: string, line?: number, side?: DiffSide) =>
  `${path}:${line}:${side ?? 'any'}`;

export function createNavigationFilters({ files, comments, viewMode, reviewedFiles }: Options) {
  const commented = new Set(
    comments.map(({ file, line, side }) =>
      commentKey(file, Array.isArray(line) ? line[0] : line, side),
    ),
  );
  const hasComment = (path: string, { oldLineNumber, newLineNumber }: DiffLine) =>
    [
      commentKey(path, oldLineNumber, 'old'),
      commentKey(path, oldLineNumber),
      commentKey(path, newLineNumber, 'new'),
      commentKey(path, newLineNumber),
    ].some((key) => commented.has(key));

  const isUnreviewed = ({ fileIndex }: CursorPosition) => {
    const file = files[fileIndex];
    return file !== undefined && !reviewedFiles.has(file.path);
  };
  const isChanged = (position: CursorPosition) =>
    (lineAt(position, files)?.type ?? 'normal') !== 'normal';

  return {
    line: (position: CursorPosition) =>
      isUnreviewed(position) && (viewMode === 'unified' || hasContentOnSide(position, files)),

    chunk: (position: CursorPosition) =>
      isUnreviewed(position) &&
      isChanged(position) &&
      !isChanged({ ...position, lineIndex: position.lineIndex - 1 }),

    comment: (position: CursorPosition) => {
      const path = files[position.fileIndex]?.path;
      const line = lineAt(position, files);
      return Boolean(path && line && isUnreviewed(position) && hasComment(path, line));
    },

    file: ({ chunkIndex, lineIndex }: CursorPosition) => chunkIndex === 0 && lineIndex === 0,
  };
}
