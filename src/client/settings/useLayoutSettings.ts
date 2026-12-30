import { useCallback, useEffect, useRef, useState } from 'react';

import type { DiffViewMode } from '@/types/diff';
import { DEFAULT_DIFF_VIEW_MODE, normalizeDiffViewMode } from '@/client/diff/diffMode';
import { saveClientSettings, useFirstClientSettings } from '@/client/settings/userSettings';

const DIFF_VIEW_MODE_STORAGE_KEY = 'reins.diffViewMode';
const SIDEBAR_WIDTH_STORAGE_KEY = 'reins.sidebarWidth';
const SIDEBAR_MIN_WIDTH = 200;
const SIDEBAR_MAX_WIDTH = 600;
const SIDEBAR_DEFAULT_WIDTH = 280;

export function useLayoutSettings() {
  const [diffMode, setDiffMode] = useState(initialDiffMode);
  const [sidebarWidth, setSidebarWidth] = useState(initialSidebarWidth);
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);

  const changeDiffMode = useCallback((mode: DiffViewMode) => {
    setDiffMode(mode);
    writeLocal(DIFF_VIEW_MODE_STORAGE_KEY, mode);
    saveClientSettings({ diffViewMode: mode });
  }, []);

  useFirstClientSettings((client) => {
    const savedMode = parseDiffViewMode(client.diffViewMode);
    const savedWidth = parseSidebarWidth(client.sidebarWidth);
    if (savedMode !== null) {
      setDiffMode(savedMode);
    }
    if (savedWidth !== null) {
      setSidebarWidth(savedWidth);
    }

    const unsaved: Record<string, unknown> = {};
    const localMode = localDiffMode();
    if (savedMode === null && localMode !== null) {
      unsaved.diffViewMode = localMode;
    }
    const localWidth = localSidebarWidth();
    if (savedWidth === null && localWidth !== null) {
      unsaved.sidebarWidth = localWidth;
    }
    if (Object.keys(unsaved).length > 0) {
      saveClientSettings(unsaved);
    }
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

  function startSidebarResize(event: React.MouseEvent): void {
    event.preventDefault();
    setIsResizingSidebar(true);
    const startX = event.clientX;
    const startWidth = sidebarWidth;

    function handleMouseMove(move: MouseEvent): void {
      setSidebarWidth(clampSidebarWidth(startWidth + move.clientX - startX));
    }

    function handleMouseUp(): void {
      setIsResizingSidebar(false);
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    }

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  }

  return { diffMode, changeDiffMode, sidebarWidth, isResizingSidebar, startSidebarResize };
}

function initialDiffMode(): DiffViewMode {
  const saved = localDiffMode();
  if (saved === null) {
    return DEFAULT_DIFF_VIEW_MODE;
  }
  return saved;
}

function initialSidebarWidth(): number {
  const saved = localSidebarWidth();
  if (saved === null) {
    return SIDEBAR_DEFAULT_WIDTH;
  }
  return saved;
}

function localDiffMode(): DiffViewMode | null {
  return parseDiffViewMode(readLocal(DIFF_VIEW_MODE_STORAGE_KEY));
}

function localSidebarWidth(): number | null {
  const saved = readLocal(SIDEBAR_WIDTH_STORAGE_KEY);
  return parseSidebarWidth(Number.parseInt(saved || '', 10));
}

function clampSidebarWidth(width: number): number {
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, width));
}

function parseDiffViewMode(value: unknown): DiffViewMode | null {
  if (value === 'split' || value === 'side-by-side' || value === 'unified' || value === 'inline') {
    return normalizeDiffViewMode(value);
  }
  return null;
}

function parseSidebarWidth(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return clampSidebarWidth(value);
  }
  return null;
}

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
