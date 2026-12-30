import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useHotkeys } from 'react-hotkeys-hook';

import type { DiffFile, DiffViewMode } from '@/types/diff';
import { DEFAULT_DIFF_VIEW_MODE } from '@/client/diff/diffMode';
import { type CursorLine, cursorLineAt, findCursorLine } from '@/client/keyboard/cursorLine';
import { fixSide, getElementId, hasContentOnSide, lineAt } from '@/client/keyboard/lineHelpers';
import { BEFORE_FIRST_LINE, findNextMatchingPosition } from '@/client/keyboard/navigationCore';
import { createNavigationFilters } from '@/client/keyboard/navigationFilters';
import { positionOnSide } from '@/client/keyboard/positionOnSide';
import { findScrollContainer, findShownPane, scrollToElement } from '@/client/keyboard/scrollUtils';
import { hasCommandKey, SHORTCUT_SCOPE } from '@/client/keyboard/shortcutScope';
import type { CursorPosition, UseKeyboardNavigationProps } from '@/client/keyboard/types';
import { useGoKeys } from '@/client/keyboard/useGoKeys';

const CONTROLS = 'button, a, summary, [role="button"], [role="checkbox"]';
const START_SIDE = { split: 'left', unified: 'right' } as const;

type Direction = 'next' | 'prev';

export function useKeyboardNavigation({
  files,
  comments,
  viewMode = DEFAULT_DIFF_VIEW_MODE,
  reviewedFiles,
  onToggleReviewed,
  onToggleWholeFile,
  onCreateComment,
  onLook,
  onRefresh,
  getHoveredFileIndex,
  enabled = true,
  isShowingFiles = true,
  bracketsStepFiles = true,
}: UseKeyboardNavigationProps) {
  const isSplit = viewMode === 'split';
  const [cursor, setCursor] = useState<CursorPosition | null>(null);
  const [isHelpOpen, setIsHelpOpen] = useState(false);

  const lastCursorRef = useRef<CursorPosition | null>(null);
  useEffect(() => {
    if (cursor) {
      lastCursorRef.current = cursor;
    }
  }, [cursor]);

  const moveTo = useCallback(
    (position: CursorPosition) => {
      setCursor(position);
      scrollToElement(getElementId(position, viewMode));
    },
    [viewMode],
  );

  const cursorLineRef = useRef<{ cursor: CursorPosition; line: CursorLine } | null>(null);
  useEffect(() => {
    if (!cursor) {
      cursorLineRef.current = null;
      return;
    }

    const known = cursorLineRef.current;
    if (known === null || known.cursor !== cursor) {
      const line = cursorLineAt(cursor, files);
      cursorLineRef.current = line && { cursor, line };
      return;
    }

    const found = findCursorLine(known.line, cursor, files);
    if (found !== null && !isSameLine(found, cursor)) {
      moveTo(fixSide(found, files));
    }
  }, [cursor, files, moveTo]);

  const filters = useMemo(
    () => createNavigationFilters({ files, comments, viewMode, reviewedFiles }),
    [files, comments, viewMode, reviewedFiles],
  );

  function navigate(kind: keyof typeof filters, direction: Direction): () => void {
    return () => {
      const start = cursor ?? lastCursorRef.current ?? BEFORE_FIRST_LINE;
      const position = findNextMatchingPosition({ start, direction, filter: filters[kind], files });
      if (position) {
        moveTo(position);
      }
    };
  }

  function switchSide(side: CursorPosition['side']): () => void {
    return () => {
      const position = cursor && positionOnSide(cursor, side, files);
      if (position) {
        moveTo(position);
      }
    };
  }

  function moveToCenterOfViewport(): void {
    const position = closestToCenter(shownPositions(files, viewMode), viewMode);
    if (position) {
      setCursor(position);
    }
  }

  const setCursorPosition = useCallback(
    (position: CursorPosition | null) => {
      if (position) {
        moveTo(fixSide(position, files));
      } else {
        setCursor(null);
      }
    },
    [files, moveTo],
  );

  function moveToFirstLineFrom(direction: Direction): void {
    const side = cursor?.side ?? BEFORE_FIRST_LINE.side;
    const start = { ...BEFORE_FIRST_LINE, side };
    const position = findNextMatchingPosition({ start, direction, filter: filters.line, files });
    if (position) {
      moveTo(position);
    }
  }

  function goToTop(): void {
    const pane = findShownPane();
    if (pane) {
      pane.scrollTop = 0;
    }
    if (isShowingFiles) {
      moveToFirstLineFrom('next');
    }
  }

  function goToBottom(): void {
    const pane = findShownPane();
    if (pane) {
      pane.scrollTop = pane.scrollHeight;
    }
    if (isShowingFiles) {
      moveToFirstLineFrom('prev');
    }
  }

  function scrollHalfPage(direction: 1 | -1): () => void {
    return () => {
      const pane = findShownPane();
      if (!pane) {
        return;
      }
      pane.scrollTop += (direction * pane.clientHeight) / 2;
      if (isShowingFiles) {
        moveToCenterOfViewport();
      }
    };
  }

  const startOfFile = useCallback(
    (fileIndex: number): CursorPosition => ({
      fileIndex,
      chunkIndex: 0,
      lineIndex: 0,
      side: START_SIDE[viewMode],
    }),
    [viewMode],
  );

  const rememberFilePosition = useCallback(
    (fileIndex: number) => {
      if (hasLines(files[fileIndex])) {
        lastCursorRef.current = fixSide(startOfFile(fileIndex), files);
      }
    },
    [files, startOfFile],
  );

  function focusNextUnviewedFile(afterIndex: number): void {
    const next = files
      .map((_, index) => (afterIndex + 1 + index) % files.length)
      .filter((index) => index !== afterIndex)
      .find((index) => isUnviewedWithLines(files[index]));
    if (next !== undefined) {
      moveTo(fixSide(startOfFile(next), files));
    }
  }

  function isUnviewedWithLines(file: DiffFile | undefined): boolean {
    return file !== undefined && hasLines(file) && !reviewedFiles.has(file.path);
  }

  function currentFileIndex(): number | null {
    return cursor?.fileIndex ?? getHoveredFileIndex?.() ?? null;
  }

  function fileAt(index: number | null): DiffFile | undefined {
    if (index === null) {
      return undefined;
    }
    return files[index];
  }

  function handleFirstFile(): void {
    if (files.length > 0) {
      moveTo(startOfFile(0));
    }
  }

  function handleLastFile(): void {
    const last = files.at(-1);
    if (last !== undefined && last.chunks.length > 0) {
      moveTo(startOfFile(files.length - 1));
    }
  }

  function handleToggleReviewed(): void {
    const file = fileAt(currentFileIndex());
    if (file) {
      onToggleReviewed(file.path);
    }
  }

  function handleToggleWholeFile(event: KeyboardEvent): void {
    const file = fileAt(currentFileIndex());
    if (!file || !onToggleWholeFile || isOnFocusedControl(event.target)) {
      return;
    }

    event.preventDefault();
    if (!event.repeat) {
      onToggleWholeFile(file.path);
    }
  }

  function handleReviewAndGoToNext(): void {
    const fileIndex = currentFileIndex() ?? lastCursorRef.current?.fileIndex ?? null;
    const file = fileAt(fileIndex);
    if (fileIndex === null || !file) {
      return;
    }

    if (!reviewedFiles.has(file.path)) {
      onToggleReviewed(file.path);
    }
    focusNextUnviewedFile(fileIndex);
  }

  function handleRefresh(): void {
    onRefresh?.();
  }

  function handleCreateComment(): void {
    const line = cursor && lineAt(cursor, files);
    if (line && line.type !== 'delete') {
      onCreateComment?.();
    }
  }

  function handleLook(): void {
    const file = cursor && files[cursor.fileIndex];
    const line = cursor && lineAt(cursor, files);
    if (file && line?.newLineNumber && line.type !== 'delete') {
      onLook?.(file.path, line.newLineNumber);
    }
  }

  function handleOpenHelp(): void {
    setIsHelpOpen(true);
  }

  function handleMoveToCenter(event: KeyboardEvent): void {
    const hasModifier = event.ctrlKey || event.altKey || event.shiftKey || event.metaKey;
    if (hasModifier) {
      return;
    }
    moveToCenterOfViewport();
    event.preventDefault();
  }

  const pageOptions = {
    enabled,
    scopes: SHORTCUT_SCOPE,
    enableOnFormTags: false,
    preventDefault: true,
  };
  const fileOptions = { ...pageOptions, enabled: enabled && isShowingFiles };
  const splitOptions = { ...fileOptions, enabled: fileOptions.enabled && isSplit };
  const symbolOptions = { ...fileOptions, useKey: true, ignoreEventWhen: hasCommandKey };
  const bracketOptions = { ...symbolOptions, enabled: fileOptions.enabled && bracketsStepFiles };

  useGoKeys({ g: goToTop }, enabled);
  useHotkeys('shift+g', goToBottom, pageOptions);
  useHotkeys('ctrl+d', scrollHalfPage(1), pageOptions);
  useHotkeys('ctrl+u', scrollHalfPage(-1), pageOptions);

  useHotkeys('j, down', navigate('line', 'next'), fileOptions);
  useHotkeys('k, up', navigate('line', 'prev'), fileOptions);
  useHotkeys('n', navigate('chunk', 'next'), fileOptions);
  useHotkeys('p', navigate('chunk', 'prev'), fileOptions);
  useHotkeys('shift+n', navigate('comment', 'next'), fileOptions);
  useHotkeys('shift+p', navigate('comment', 'prev'), fileOptions);
  useHotkeys(']', navigate('file', 'next'), bracketOptions);
  useHotkeys('[', navigate('file', 'prev'), bracketOptions);
  useHotkeys('{', handleFirstFile, symbolOptions);
  useHotkeys('}', handleLastFile, symbolOptions);
  useHotkeys('h, left', switchSide('left'), splitOptions);
  useHotkeys('l, right', switchSide('right'), splitOptions);

  useHotkeys('v', handleToggleReviewed, fileOptions);
  useHotkeys('shift+v', handleReviewAndGoToNext, fileOptions);
  useHotkeys('space', handleToggleWholeFile, { ...fileOptions, preventDefault: false });
  useHotkeys('shift+r', handleRefresh, pageOptions);
  useHotkeys('c', handleCreateComment, fileOptions);
  useHotkeys('d', handleLook, fileOptions);
  useHotkeys('?', handleOpenHelp, { ...symbolOptions, enabled });
  useHotkeys('.', handleMoveToCenter, { ...fileOptions, useKey: true, preventDefault: false });

  return { cursor, isHelpOpen, setIsHelpOpen, setCursorPosition, rememberFilePosition };
}

function isSameLine(found: Omit<CursorPosition, 'fileIndex'>, cursor: CursorPosition): boolean {
  return found.chunkIndex === cursor.chunkIndex && found.lineIndex === cursor.lineIndex;
}

function isOnFocusedControl(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  const control = target.closest(CONTROLS);
  return control !== null && control.matches(':focus-visible');
}

function hasLines(file: DiffFile | undefined): boolean {
  return file?.chunks[0]?.lines[0] !== undefined;
}

function shownPositions(files: DiffFile[], viewMode: DiffViewMode): CursorPosition[] {
  if (viewMode === 'unified') {
    return allPositions(files, ['right']);
  }
  const positions = allPositions(files, ['left', 'right']);
  return positions.filter((position) => hasContentOnSide(position, files));
}

function allPositions(files: DiffFile[], sides: CursorPosition['side'][]): CursorPosition[] {
  return files.flatMap((file, fileIndex) =>
    file.chunks.flatMap((chunk, chunkIndex) =>
      chunk.lines.flatMap((_, lineIndex) =>
        sides.map((side) => ({ fileIndex, chunkIndex, lineIndex, side })),
      ),
    ),
  );
}

function closestToCenter(
  positions: CursorPosition[],
  viewMode: DiffViewMode,
): CursorPosition | null {
  const container = findScrollContainer()?.getBoundingClientRect();
  if (container === undefined) {
    return null;
  }

  const center = container.top + container.height / 2;
  let closest: CursorPosition | null = null;
  let closestDistance = Infinity;
  positions.forEach((position) => {
    const element = document.getElementById(getElementId(position, viewMode));
    if (element === null) {
      return;
    }

    const rect = element.getBoundingClientRect();
    const isOnScreen = rect.top < container.bottom && rect.bottom > container.top;
    const distance = Math.abs(rect.top + rect.height / 2 - center);
    if (isOnScreen && distance < closestDistance) {
      closest = position;
      closestDistance = distance;
    }
  });
  return closest;
}
