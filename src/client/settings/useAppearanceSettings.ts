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

export function useAppearanceSettings() {
  const [settings, setSettings] = useState(initialSettings);

  const adoptSettings = useCallback((next: AppearanceSettings) => {
    setSettings(next);
    cacheSettings(next);
  }, []);

  useFirstClientSettings((client) => {
    const remote = normalizeStoredSettings(client[APPEARANCE_SETTINGS_KEY]);
    if (remote) {
      adoptSettings(remote);
    } else if (readCachedSettings()) {
      saveClientSettings({ [APPEARANCE_SETTINGS_KEY]: settings });
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--app-font-size', `${settings.fontSize}px`);
    root.style.setProperty('--app-font-family', settings.fontFamily);

    function apply(resolvedTheme: ResolvedTheme): void {
      applyResolvedTheme(resolvedTheme, settings.colorVision, settings.palette);
      if (isSyntaxThemeForResolvedTheme(settings.syntaxTheme, resolvedTheme)) {
        return;
      }

      const syntaxTheme = getDefaultSyntaxTheme(resolvedTheme, settings.palette);
      adoptSettings({ ...settings, syntaxTheme });
    }

    apply(resolveThemePreference(settings.theme));
    if (settings.theme !== 'auto') {
      return undefined;
    }

    const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
    function handleChange(event: MediaQueryListEvent): void {
      if (event.matches) {
        apply('dark');
      } else {
        apply('light');
      }
    }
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
      if (remote && !hasUnsavedClientSetting(APPEARANCE_SETTINGS_KEY)) {
        adoptSettings(remote);
      }
    },
    [adoptSettings],
  );

  return useMemo(
    () => ({ settings, updateSettings, applyRemoteSettings }),
    [settings, updateSettings, applyRemoteSettings],
  );
}

function initialSettings(): AppearanceSettings {
  const cached = readCachedSettings();
  if (cached === null) {
    return DEFAULT_APPEARANCE_SETTINGS;
  }
  return cached;
}

function normalizeStoredSettings(raw: unknown): AppearanceSettings | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }

  const stored = raw as Partial<AppearanceSettings>;
  return {
    ...DEFAULT_APPEARANCE_SETTINGS,
    ...stored,
    autoViewedPatterns: normalizeAutoViewedPatterns(stored.autoViewedPatterns),
  };
}

function readCachedSettings(): AppearanceSettings | null {
  try {
    const saved = localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (saved === null) {
      return null;
    }
    return normalizeStoredSettings(JSON.parse(saved));
  } catch (error) {
    console.warn('Failed to load appearance settings from localStorage:', error);
    return null;
  }
}

function cacheSettings(settings: AppearanceSettings): void {
  try {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(settings));
  } catch (error) {
    console.warn('Failed to save appearance settings to localStorage:', error);
  }
}
