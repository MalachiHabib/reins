import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useHotkeys } from 'react-hotkeys-hook';

import type { DiffFile } from '@/types/diff';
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

function closestToCenter(positions: CursorPosition[], idOf: (position: CursorPosition) => string) {
  const container = findScrollContainer()?.getBoundingClientRect();
  if (!container) return null;
  const center = container.top + container.height / 2;

  let closest: { position: CursorPosition; distance: number } | null = null;
  for (const position of positions) {
    const rect = document.getElementById(idOf(position))?.getBoundingClientRect();
    if (!rect || rect.top >= container.bottom || rect.bottom <= container.top) continue;
    const distance = Math.abs(rect.top + rect.height / 2 - center);
    if (!closest || distance < closest.distance) closest = { position, distance };
  }
  return closest?.position ?? null;
}

const allPositions = (files: DiffFile[], sides: CursorPosition['side'][]) =>
  files.flatMap(({ chunks }, fileIndex) =>
    chunks.flatMap(({ lines }, chunkIndex) =>
      lines.flatMap((_, lineIndex) =>
        sides.map((side): CursorPosition => ({ fileIndex, chunkIndex, lineIndex, side })),
      ),
    ),
  );

const hasLines = (file: DiffFile | undefined) => file?.chunks[0]?.lines[0] !== undefined;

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
    if (cursor) lastCursorRef.current = cursor;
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
    if (known?.cursor === cursor) {
      const found = findCursorLine(known.line, cursor, files);
      const hasMoved =
        found && (found.chunkIndex !== cursor.chunkIndex || found.lineIndex !== cursor.lineIndex);
      if (hasMoved) moveTo(fixSide(found, files));
      return;
    }
    const line = cursorLineAt(cursor, files);
    cursorLineRef.current = line && { cursor, line };
  }, [cursor, files, moveTo]);

  const filters = useMemo(
    () => createNavigationFilters({ files, comments, viewMode, reviewedFiles }),
    [files, comments, viewMode, reviewedFiles],
  );

  const navigate = (kind: keyof typeof filters, direction: 'next' | 'prev') => () => {
    const start = cursor ?? lastCursorRef.current ?? BEFORE_FIRST_LINE;
    const position = findNextMatchingPosition({ start, direction, filter: filters[kind], files });
    if (position) moveTo(position);
  };

  const switchSide = (side: CursorPosition['side']) => () => {
    const position = cursor && positionOnSide(cursor, side, files);
    if (position) moveTo(position);
  };

  const moveToCenterOfViewport = () => {
    const shown = isSplit
      ? allPositions(files, ['left', 'right']).filter((at) => hasContentOnSide(at, files))
      : allPositions(files, ['right']);
    const position = closestToCenter(shown, (at) => getElementId(at, viewMode));
    if (position) setCursor(position);
  };

  const setCursorPosition = useCallback(
    (position: CursorPosition | null) => {
      if (position) moveTo(fixSide(position, files));
      else setCursor(null);
    },
    [files, moveTo],
  );

  const goToEdge = (edge: 'top' | 'bottom') => () => {
    const pane = findShownPane();
    if (pane) pane.scrollTop = edge === 'top' ? 0 : pane.scrollHeight;
    if (!isShowingFiles) return;

    const position = findNextMatchingPosition({
      start: { ...BEFORE_FIRST_LINE, side: cursor?.side ?? BEFORE_FIRST_LINE.side },
      direction: edge === 'top' ? 'next' : 'prev',
      filter: filters.line,
      files,
    });
    if (position) moveTo(position);
  };

  const scrollHalfPage = (direction: 1 | -1) => () => {
    const pane = findShownPane();
    if (!pane) return;
    pane.scrollTop += (direction * pane.clientHeight) / 2;
    if (isShowingFiles) moveToCenterOfViewport();
  };

  const startOfFile = useCallback(
    (fileIndex: number): CursorPosition => ({
      fileIndex,
      chunkIndex: 0,
      lineIndex: 0,
      side: isSplit ? 'left' : 'right',
    }),
    [isSplit],
  );

  const rememberFilePosition = useCallback(
    (fileIndex: number) => {
      if (hasLines(files[fileIndex])) {
        lastCursorRef.current = fixSide(startOfFile(fileIndex), files);
      }
    },
    [files, startOfFile],
  );

  const focusNextUnviewedFile = (afterIndex: number) => {
    const next = files
      .map((_, index) => (afterIndex + 1 + index) % files.length)
      .find((index) => {
        const file = files[index];
        return index !== afterIndex && file && hasLines(file) && !reviewedFiles.has(file.path);
      });
    if (next !== undefined) moveTo(fixSide(startOfFile(next), files));
  };

  const currentFileIndex = () => cursor?.fileIndex ?? getHoveredFileIndex?.() ?? null;
  const fileAt = (index: number | null) => (index === null ? undefined : files[index]);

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

  useGoKeys({ g: goToEdge('top') }, enabled);
  useHotkeys('shift+g', goToEdge('bottom'), pageOptions);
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
  useHotkeys('{', () => files.length > 0 && moveTo(startOfFile(0)), symbolOptions);
  useHotkeys(
    '}',
    () => files.at(-1)?.chunks.length && moveTo(startOfFile(files.length - 1)),
    symbolOptions,
  );
  useHotkeys('h, left', switchSide('left'), splitOptions);
  useHotkeys('l, right', switchSide('right'), splitOptions);

  useHotkeys(
    'v',
    () => {
      const file = fileAt(currentFileIndex());
      if (file) onToggleReviewed(file.path);
    },
    fileOptions,
  );

  useHotkeys(
    'space',
    (event) => {
      const control =
        event.target instanceof Element &&
        event.target.closest('button, a, summary, [role="button"], [role="checkbox"]');
      if (control && control.matches(':focus-visible')) return;

      const file = fileAt(currentFileIndex());
      if (!file || !onToggleWholeFile) return;
      event.preventDefault();
      if (!event.repeat) onToggleWholeFile(file.path);
    },
    { ...fileOptions, preventDefault: false },
  );

  useHotkeys(
    'shift+v',
    () => {
      const fileIndex = currentFileIndex() ?? lastCursorRef.current?.fileIndex ?? null;
      const file = fileAt(fileIndex);
      if (fileIndex === null || !file) return;
      if (!reviewedFiles.has(file.path)) onToggleReviewed(file.path);
      focusNextUnviewedFile(fileIndex);
    },
    fileOptions,
  );

  useHotkeys('shift+r', () => onRefresh?.(), pageOptions);

  useHotkeys(
    'c',
    () => {
      const line = cursor && lineAt(cursor, files);
      if (line && line.type !== 'delete') onCreateComment?.();
    },
    fileOptions,
  );

  useHotkeys(
    'd',
    () => {
      const file = cursor && files[cursor.fileIndex];
      const line = cursor && lineAt(cursor, files);
      if (file && line?.newLineNumber && line.type !== 'delete') {
        onLook?.(file.path, line.newLineNumber);
      }
    },
    fileOptions,
  );

  useHotkeys('?', () => setIsHelpOpen(true), { ...symbolOptions, enabled });

  useHotkeys(
    '.',
    (event) => {
      if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return;
      moveToCenterOfViewport();
      event.preventDefault();
    },
    { ...fileOptions, useKey: true, preventDefault: false },
  );

  return { cursor, isHelpOpen, setIsHelpOpen, setCursorPosition, rememberFilePosition };
}
