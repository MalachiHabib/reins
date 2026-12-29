import { useCallback, useEffect, useRef, useState } from 'react';

import type { DiffViewMode } from '@/types/diff';
import { DEFAULT_DIFF_VIEW_MODE, normalizeDiffViewMode } from '@/client/diff/diffMode';
import { saveClientSettings, useFirstClientSettings } from '@/client/settings/userSettings';

const DIFF_VIEW_MODE_STORAGE_KEY = 'reins.diffViewMode';
const SIDEBAR_WIDTH_STORAGE_KEY = 'reins.sidebarWidth';
const SIDEBAR_MIN_WIDTH = 200;
const SIDEBAR_MAX_WIDTH = 600;
const SIDEBAR_DEFAULT_WIDTH = 280;

const clampSidebarWidth = (width: number) =>
  Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, width));

const parseDiffViewMode = (value: unknown): DiffViewMode | null =>
  value === 'split' || value === 'side-by-side' || value === 'unified' || value === 'inline'
    ? normalizeDiffViewMode(value)
    : null;

const parseSidebarWidth = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? clampSidebarWidth(value) : null;

function readLocal(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocal(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {}
}

const localDiffMode = () => parseDiffViewMode(readLocal(DIFF_VIEW_MODE_STORAGE_KEY));
const localSidebarWidth = () =>
  parseSidebarWidth(Number.parseInt(readLocal(SIDEBAR_WIDTH_STORAGE_KEY) ?? '', 10));

export function useLayoutSettings() {
  const [diffMode, setDiffMode] = useState(() => localDiffMode() ?? DEFAULT_DIFF_VIEW_MODE);
  const [sidebarWidth, setSidebarWidth] = useState(
    () => localSidebarWidth() ?? SIDEBAR_DEFAULT_WIDTH,
  );
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);

  const changeDiffMode = useCallback((mode: DiffViewMode) => {
    setDiffMode(mode);
    writeLocal(DIFF_VIEW_MODE_STORAGE_KEY, mode);
    saveClientSettings({ diffViewMode: mode });
  }, []);

  useFirstClientSettings((client) => {
    const savedMode = parseDiffViewMode(client.diffViewMode);
    const savedWidth = parseSidebarWidth(client.sidebarWidth);
    if (savedMode) setDiffMode(savedMode);
    if (savedWidth !== null) setSidebarWidth(savedWidth);

    const localMode = localDiffMode();
    const localWidth = localSidebarWidth();
    const unsaved = {
      ...(!savedMode && localMode && { diffViewMode: localMode }),
      ...(savedWidth === null && localWidth !== null && { sidebarWidth: localWidth }),
    };
    if (Object.keys(unsaved).length > 0) saveClientSettings(unsaved);
  });

  const skipInitialSidebarWidthSaveRef = useRef(true);
  useEffect(() => {
    writeLocal(SIDEBAR_WIDTH_STORAGE_KEY, String(sidebarWidth));
    if (skipInitialSidebarWidthSaveRef.current) {
      skipInitialSidebarWidthSaveRef.current = false;
      return;
    }
    saveClientSettings({ sidebarWidth });
  }, [sidebarWidth]);

  const startSidebarResize = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizingSidebar(true);
    const startX = e.clientX;
    const startWidth = sidebarWidth;

    const handleMouseMove = (move: MouseEvent) =>
      setSidebarWidth(clampSidebarWidth(startWidth + move.clientX - startX));

    const handleMouseUp = () => {
      setIsResizingSidebar(false);
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  return { diffMode, changeDiffMode, sidebarWidth, isResizingSidebar, startSidebarResize };
}
