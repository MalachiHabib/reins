import type { DiffFile, DiffLine, DiffSide, DiffViewMode } from '@/types/diff';
import { hasContentOnSide, lineAt } from '@/client/keyboard/lineHelpers';
import type { CommentNavigationItem, CursorPosition } from '@/client/keyboard/types';

type Options = {
  files: DiffFile[];
  comments: CommentNavigationItem[];
  viewMode: DiffViewMode;
  reviewedFiles: Set<string>;
};

export function createNavigationFilters({ files, comments, viewMode, reviewedFiles }: Options) {
  const commentKeys = new Set(comments.map(keyOfComment));

  function isUnreviewed(position: CursorPosition): boolean {
    const file = files[position.fileIndex];
    return file !== undefined && !reviewedFiles.has(file.path);
  }

  function isChanged(position: CursorPosition): boolean {
    const line = lineAt(position, files);
    return line !== undefined && line.type !== 'normal';
  }

  function isShownLine(position: CursorPosition): boolean {
    const isShown = viewMode === 'unified' || hasContentOnSide(position, files);
    return isShown && isUnreviewed(position);
  }

  function isStartOfChange(position: CursorPosition): boolean {
    const lineBefore = { ...position, lineIndex: position.lineIndex - 1 };
    return isUnreviewed(position) && isChanged(position) && !isChanged(lineBefore);
  }

  function isCommented(position: CursorPosition): boolean {
    const file = files[position.fileIndex];
    const line = lineAt(position, files);
    if (file === undefined || line === undefined || reviewedFiles.has(file.path)) {
      return false;
    }
    return keysOfLine(file.path, line).some((key) => commentKeys.has(key));
  }

  return {
    line: isShownLine,
    chunk: isStartOfChange,
    comment: isCommented,
    file: isStartOfFile,
  };
}

function isStartOfFile(position: CursorPosition): boolean {
  return position.chunkIndex === 0 && position.lineIndex === 0;
}

function keyOfComment(comment: CommentNavigationItem): string {
  const line = Array.isArray(comment.line) ? comment.line[0] : comment.line;
  return commentKey(comment.file, line, comment.side);
}

function keysOfLine(path: string, line: DiffLine): string[] {
  return [
    commentKey(path, line.oldLineNumber, 'old'),
    commentKey(path, line.oldLineNumber),
    commentKey(path, line.newLineNumber, 'new'),
    commentKey(path, line.newLineNumber),
  ];
}

function commentKey(path: string, line?: number, side: DiffSide | 'any' = 'any'): string {
  return `${path}:${line}:${side}`;
}
