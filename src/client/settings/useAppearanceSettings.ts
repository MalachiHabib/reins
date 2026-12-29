import { useCallback, useEffect, useMemo, useState } from 'react';

import { normalizeAutoViewedPatterns } from '@/client/diff/autoViewedPatterns';
import {
  type AppearanceSettings,
  DEFAULT_APPEARANCE_SETTINGS,
} from '@/client/settings/appearanceSettings';
import {
  APPEARANCE_STORAGE_KEY,
  applyResolvedTheme,
  resolveThemePreference,
  type ResolvedTheme,
} from '@/client/settings/appearanceTheme';
import {
  hasUnsavedClientSetting,
  saveClientSettings,
  useFirstClientSettings,
} from '@/client/settings/userSettings';
import { getDefaultSyntaxTheme, isSyntaxThemeForResolvedTheme } from '@/client/syntax/themeLoader';

const APPEARANCE_SETTINGS_KEY = 'appearance';

function normalizeStoredSettings(raw: unknown): AppearanceSettings | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const stored = raw as Partial<AppearanceSettings>;
  return {
    ...DEFAULT_APPEARANCE_SETTINGS,
    ...stored,
    autoViewedPatterns: normalizeAutoViewedPatterns(stored.autoViewedPatterns),
  };
}

function readCachedSettings(): AppearanceSettings | null {
  try {
    return normalizeStoredSettings(
      JSON.parse(localStorage.getItem(APPEARANCE_STORAGE_KEY) ?? 'null'),
    );
  } catch (error) {
    console.warn('Failed to load appearance settings from localStorage:', error);
    return null;
  }
}

function cacheSettings(settings: AppearanceSettings) {
  try {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(settings));
  } catch (error) {
    console.warn('Failed to save appearance settings to localStorage:', error);
  }
}

export function useAppearanceSettings() {
  const [settings, setSettings] = useState(
    () => readCachedSettings() ?? DEFAULT_APPEARANCE_SETTINGS,
  );

  const adoptSettings = useCallback((next: AppearanceSettings) => {
    setSettings(next);
    cacheSettings(next);
  }, []);

  useFirstClientSettings((client) => {
    const remote = normalizeStoredSettings(client[APPEARANCE_SETTINGS_KEY]);
    if (remote) adoptSettings(remote);
    else if (readCachedSettings()) saveClientSettings({ [APPEARANCE_SETTINGS_KEY]: settings });
  });

  useEffect(() => {
    const { fontSize, fontFamily, theme, colorVision, palette, syntaxTheme } = settings;
    const root = document.documentElement;
    root.style.setProperty('--app-font-size', `${fontSize}px`);
    root.style.setProperty('--app-font-family', fontFamily);

    const apply = (resolvedTheme: ResolvedTheme) => {
      applyResolvedTheme(resolvedTheme, colorVision, palette);
      if (isSyntaxThemeForResolvedTheme(syntaxTheme, resolvedTheme)) return;
      adoptSettings({ ...settings, syntaxTheme: getDefaultSyntaxTheme(resolvedTheme, palette) });
    };

    apply(resolveThemePreference(theme));
    if (theme !== 'auto') return undefined;
    const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (event: MediaQueryListEvent) => apply(event.matches ? 'dark' : 'light');
    darkQuery.addEventListener('change', handleChange);
    return () => darkQuery.removeEventListener('change', handleChange);
  }, [settings, adoptSettings]);

  const updateSettings = useCallback(
    (next: AppearanceSettings) => {
      adoptSettings(next);
      saveClientSettings({ [APPEARANCE_SETTINGS_KEY]: next });
    },
    [adoptSettings],
  );

  const applyRemoteSettings = useCallback(
    (appearance: unknown) => {
      const remote = normalizeStoredSettings(appearance);
      if (remote && !hasUnsavedClientSetting(APPEARANCE_SETTINGS_KEY)) adoptSettings(remote);
    },
    [adoptSettings],
  );

  return useMemo(
    () => ({ settings, updateSettings, applyRemoteSettings }),
    [settings, updateSettings, applyRemoteSettings],
  );
}
