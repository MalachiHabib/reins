import { ZED_DARK_VALUES, ZED_LIGHT_VALUES } from '@/client/settings/zedPalette';

type ThemePreference = 'light' | 'dark' | 'auto';

export type ColorVisionMode = 'normal' | 'deuteranopia';

export type ResolvedTheme = 'light' | 'dark';

export type Palette = 'github' | 'zed';

const THEME_ATTRIBUTE = 'data-theme';

const DARK_THEME_VALUES = {
  '--color-github-bg-primary': '#0d1117',
  '--color-github-bg-secondary': '#161b22',
  '--color-github-bg-tertiary': '#21262d',
  '--color-github-border': '#30363d',
  '--color-github-text-primary': '#f0f6fc',
  '--color-github-text-secondary': '#8b949e',
  '--color-github-text-muted': '#6e7681',
  '--color-github-accent': '#238636',
  '--color-github-danger': '#da3633',
  '--color-github-warning': '#d29922',
  '--color-diff-addition-text': '#238636',
  '--color-diff-addition-bg': '#0d4429',
  '--color-diff-addition-border': '#1b7c3d',
  '--color-diff-deletion-bg': '#67060c',
  '--color-diff-deletion-border': '#da3633',
  '--color-comment-bg': '#1c2128',
  '--color-comment-border': '#373e47',
  '--color-comment-text': '#e6edf3',
  '--color-yellow-btn-bg': 'rgba(180, 83, 9, 0.2)',
  '--color-yellow-btn-border': 'rgba(217, 119, 6, 0.5)',
  '--color-yellow-btn-text': '#fbbf24',
  '--color-yellow-btn-hover-bg': 'rgba(180, 83, 9, 0.3)',
  '--color-yellow-btn-hover-border': '#d97706',
  '--color-yellow-path-bg': 'rgba(180, 83, 9, 0.3)',
  '--color-yellow-path-text': '#fbbf24',
};

const LIGHT_THEME_VALUES = {
  '--color-github-bg-primary': '#ffffff',
  '--color-github-bg-secondary': '#f6f8fa',
  '--color-github-bg-tertiary': '#f1f3f4',
  '--color-github-border': '#d1d9e0',
  '--color-github-text-primary': '#24292f',
  '--color-github-text-secondary': '#656d76',
  '--color-github-text-muted': '#676f78',
  '--color-github-accent': '#1f883d',
  '--color-github-danger': '#cf222e',
  '--color-github-warning': '#bf8700',
  '--color-diff-addition-text': '#1f883d',
  '--color-diff-addition-bg': '#d1f4cd',
  '--color-diff-addition-border': '#1f883d',
  '--color-diff-deletion-bg': '#ffd8d3',
  '--color-diff-deletion-border': '#cf222e',
  '--color-comment-bg': '#fff8e1',
  '--color-comment-border': '#ffd54f',
  '--color-comment-text': '#5d4037',
  '--color-yellow-btn-bg': '#fef3c7',
  '--color-yellow-btn-border': '#f59e0b',
  '--color-yellow-btn-text': '#92400e',
  '--color-yellow-btn-hover-bg': '#fde68a',
  '--color-yellow-btn-hover-border': '#d97706',
  '--color-yellow-path-bg': '#fde68a',
  '--color-yellow-path-text': '#92400e',
};

const PALETTE_VALUES: Record<Palette, Record<ResolvedTheme, Record<string, string>>> = {
  github: { dark: DARK_THEME_VALUES, light: LIGHT_THEME_VALUES },
  zed: { dark: ZED_DARK_VALUES, light: ZED_LIGHT_VALUES },
};

export const APPEARANCE_STORAGE_KEY = 'reins-appearance-settings';

const isThemePreference = (value: unknown): value is ThemePreference =>
  value === 'light' || value === 'dark' || value === 'auto';

const isColorVisionMode = (value: unknown): value is ColorVisionMode =>
  value === 'normal' || value === 'deuteranopia';

const isPalette = (value: unknown): value is Palette => value === 'github' || value === 'zed';

const isResolvedTheme = (value: string | null): value is ResolvedTheme =>
  value === 'light' || value === 'dark';

type StoredAppearance = {
  colorVision?: ColorVisionMode;
  palette?: Palette;
  theme?: ThemePreference;
};

function readStoredAppearance(): StoredAppearance {
  try {
    const stored = JSON.parse(
      window.localStorage.getItem(APPEARANCE_STORAGE_KEY) ?? 'null',
    ) as Partial<Record<keyof StoredAppearance, unknown>> | null;
    return {
      theme: isThemePreference(stored?.theme) ? stored.theme : undefined,
      colorVision: isColorVisionMode(stored?.colorVision) ? stored.colorVision : undefined,
      palette: isPalette(stored?.palette) ? stored.palette : undefined,
    };
  } catch {
    return {};
  }
}

const getSystemTheme = (): ResolvedTheme =>
  window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

export function resolveThemePreference(
  preference: ThemePreference = 'auto',
  systemTheme: ResolvedTheme = getSystemTheme(),
): ResolvedTheme {
  return preference === 'auto' ? systemTheme : preference;
}

export function getResolvedTheme(): ResolvedTheme {
  const applied = document.documentElement.getAttribute(THEME_ATTRIBUTE);
  return isResolvedTheme(applied) ? applied : resolveThemePreference(readStoredAppearance().theme);
}

const DEUTERANOPIA_DARK_OVERRIDES: Record<string, string> = {
  '--color-github-accent': '#58a6ff',
  '--color-github-danger': '#d29922',
  '--color-diff-addition-text': '#58a6ff',
  '--color-diff-addition-bg': '#0c2d6b',
  '--color-diff-addition-border': '#388bfd',
  '--color-diff-deletion-bg': '#5a3600',
  '--color-diff-deletion-border': '#d29922',
};

const DEUTERANOPIA_LIGHT_OVERRIDES: Record<string, string> = {
  '--color-github-accent': '#0969da',
  '--color-github-danger': '#bf8700',
  '--color-diff-addition-text': '#0969da',
  '--color-diff-addition-bg': '#ddf4ff',
  '--color-diff-addition-border': '#0969da',
  '--color-diff-deletion-bg': '#fff8c5',
  '--color-diff-deletion-border': '#bf8700',
};

const DEUTERANOPIA_OVERRIDES: Record<ResolvedTheme, Record<string, string>> = {
  dark: DEUTERANOPIA_DARK_OVERRIDES,
  light: DEUTERANOPIA_LIGHT_OVERRIDES,
};

export function applyResolvedTheme(
  theme: ResolvedTheme,
  colorVision: ColorVisionMode = 'normal',
  palette: Palette = 'github',
) {
  const root = document.documentElement;
  root.setAttribute(THEME_ATTRIBUTE, theme);
  root.setAttribute('data-color-vision', colorVision);
  root.setAttribute('data-palette', palette);

  const colors = {
    ...PALETTE_VALUES[palette][theme],
    ...(colorVision === 'deuteranopia' && DEUTERANOPIA_OVERRIDES[theme]),
  };
  for (const [property, value] of Object.entries(colors)) root.style.setProperty(property, value);

  document.body?.style.setProperty('background-color', 'var(--color-github-bg-primary)');
  document.body?.style.setProperty('color', 'var(--color-github-text-primary)');
}

export function bootstrapAppearanceTheme(): ResolvedTheme {
  const { theme, colorVision, palette } = readStoredAppearance();
  const resolvedTheme = resolveThemePreference(theme);
  applyResolvedTheme(resolvedTheme, colorVision, palette);
  return resolvedTheme;
}
