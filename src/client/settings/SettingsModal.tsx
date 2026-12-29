import { Settings } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useHotkeys } from 'react-hotkeys-hook';

import {
  formatAutoViewedPatterns,
  parseAutoViewedPatterns,
} from '@/client/diff/autoViewedPatterns';
import { usePauseShortcuts } from '@/client/keyboard/shortcutScope';
import {
  type AppearanceSettings,
  DEFAULT_APPEARANCE_SETTINGS,
} from '@/client/settings/appearanceSettings';
import {
  resolveThemePreference,
  type ColorVisionMode,
  type Palette,
} from '@/client/settings/appearanceTheme';
import { centered, FloatingWindow } from '@/client/shared/FloatingWindow';
import { Tooltip } from '@/client/shared/Tooltip';
import {
  getDefaultSyntaxTheme,
  getThemesForResolvedTheme,
  isSyntaxThemeForResolvedTheme,
} from '@/client/syntax/themeLoader';
import type { DiffViewMode } from '@/types/diff';

type SettingsModalProps = {
  isOpen: boolean;
  onClose: () => void;
  settings: AppearanceSettings;
  onSettingsChange: (settings: AppearanceSettings) => void;
  diffMode: DiffViewMode;
  onDiffModeChange: (mode: DiffViewMode) => void;
};

const FONT_FAMILIES = [
  {
    name: 'System Font',
    value:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif',
  },
  { name: 'Menlo', value: 'Menlo, Monaco, "Courier New", monospace' },
  { name: 'SF Mono', value: 'SF Mono, Consolas, "Liberation Mono", monospace' },
  { name: 'Fira Code', value: '"Fira Code", "Courier New", monospace' },
  { name: 'JetBrains Mono', value: '"JetBrains Mono", "Courier New", monospace' },
];

type Choice<T extends string> = { id: T; label: string; tooltip?: string };

const DIFF_MODES: Choice<DiffViewMode>[] = [
  { id: 'split', label: 'Side by side' },
  { id: 'unified', label: 'One column' },
];

const THEMES: Choice<AppearanceSettings['theme']>[] = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'auto', label: 'Auto' },
];

const PALETTES: Choice<Palette>[] = [
  { id: 'github', label: 'GitHub' },
  { id: 'zed', label: 'Zed Gruvbox' },
];

const COLOR_VISION_MODES: Choice<ColorVisionMode>[] = [
  { id: 'normal', label: 'Normal' },
  {
    id: 'deuteranopia',
    label: 'Deuteranopia',
    tooltip: 'Deuteranopia mode uses blue/orange instead of green/red for diffs.',
  },
];

const SECTIONS = [
  { id: 'appearance', label: 'Appearance' },
  { id: 'review', label: 'Review' },
  { id: 'system', label: 'System' },
] as const;

const LABEL_CLASS = 'block text-sm font-medium text-github-text-primary mb-2';
const SELECT_CLASS =
  'w-full p-2 bg-github-bg-tertiary border border-github-border rounded text-github-text-primary text-sm';

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <label className={LABEL_CLASS}>{label}</label>
      {children}
    </div>
  );
}

type ChoicesProps<T extends string> = {
  label: string;
  choices: Choice<T>[];
  selected: T;
  onSelect: (id: T) => void;
};

function Choices<T extends string>({ label, choices, selected, onSelect }: ChoicesProps<T>) {
  return (
    <Field label={label}>
      <div className="flex gap-2">
        {choices.map(({ id, label: name, tooltip }) => {
          const button = (
            <button
              key={id}
              type="button"
              onClick={() => onSelect(id)}
              aria-pressed={selected === id}
              className={`px-3 py-2 text-sm rounded border transition-colors ${
                selected === id
                  ? 'bg-github-accent text-white border-github-accent'
                  : 'bg-github-bg-tertiary text-github-text-secondary border-github-border hover:text-github-text-primary'
              }`}
            >
              {name}
            </button>
          );
          return tooltip ? (
            <Tooltip key={id} content={tooltip}>
              {button}
            </Tooltip>
          ) : (
            button
          );
        })}
      </div>
    </Field>
  );
}

export function SettingsModal({
  isOpen,
  onClose,
  settings,
  onSettingsChange,
  diffMode,
  onDiffModeChange,
}: SettingsModalProps) {
  const [patterns, setPatterns] = useState(formatAutoViewedPatterns(settings.autoViewedPatterns));
  const [activeSection, setActiveSection] = useState<(typeof SECTIONS)[number]['id']>('appearance');
  useHotkeys('escape', onClose, { enabled: isOpen, enableOnFormTags: true });
  usePauseShortcuts(isOpen);

  if (!isOpen) return null;

  const change = (patch: Partial<AppearanceSettings>) =>
    onSettingsChange({ ...settings, ...patch });

  const changeTheme = (theme: AppearanceSettings['theme']) => {
    const resolved = resolveThemePreference(theme);
    const syntaxTheme = isSyntaxThemeForResolvedTheme(settings.syntaxTheme, resolved)
      ? settings.syntaxTheme
      : getDefaultSyntaxTheme(resolved, settings.palette);
    change({ theme, syntaxTheme });
  };

  const changePalette = (palette: Palette) => {
    const syntaxTheme = getDefaultSyntaxTheme(resolveThemePreference(settings.theme), palette);
    change({ palette, syntaxTheme });
  };

  const changePatterns = (text: string) => {
    setPatterns(text);
    change({ autoViewedPatterns: parseAutoViewedPatterns(text) });
  };

  const handleReset = () => {
    const { autoViewedPatterns, ...appearance } = DEFAULT_APPEARANCE_SETTINGS;
    if (activeSection === 'appearance') change(appearance);
    else changePatterns(formatAutoViewedPatterns(autoViewedPatterns));
  };

  return (
    <FloatingWindow
      label="Settings"
      title={
        <h2 className="flex items-center gap-2 text-sm font-semibold text-github-text-primary">
          <Settings size={16} />
          Settings
        </h2>
      }
      initial={centered(768, 620)}
      fit="down"
      zIndex={50}
      closeLabel="Close settings"
      onClose={onClose}
    >
      <div className="h-full min-h-0 overflow-y-auto bg-github-bg-secondary">
        <div className="flex min-h-[420px]">
          <nav
            aria-label="Settings sections"
            className="w-40 border-r border-github-border px-3 py-2"
          >
            <div className="flex flex-col gap-1">
              {SECTIONS.map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveSection(id)}
                  aria-pressed={id === activeSection}
                  className={`text-left px-3 py-2 text-sm font-medium transition-colors border-l-2 ${
                    id === activeSection
                      ? 'text-github-text-primary border-github-accent'
                      : 'text-github-text-secondary border-transparent hover:text-github-text-primary'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </nav>

          <div className="flex-1 p-6 overflow-y-auto">
            {activeSection === 'appearance' && (
              <div className="space-y-6">
                <Field label="Font Size">
                  <div className="flex items-center gap-3">
                    <input
                      type="range"
                      min="10"
                      max="20"
                      step="1"
                      value={settings.fontSize}
                      onChange={(e) => change({ fontSize: Number.parseInt(e.target.value, 10) })}
                      className="flex-1 accent-github-accent"
                    />
                    <span className="text-sm text-github-text-secondary w-8 text-right">
                      {settings.fontSize}px
                    </span>
                  </div>
                </Field>
                <Field label="Font Family">
                  <select
                    value={settings.fontFamily}
                    onChange={(e) => change({ fontFamily: e.target.value })}
                    className={SELECT_CLASS}
                  >
                    {FONT_FAMILIES.map((font) => (
                      <option key={font.value} value={font.value}>
                        {font.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Choices
                  label="Theme"
                  choices={THEMES}
                  selected={settings.theme}
                  onSelect={changeTheme}
                />
                <Choices
                  label="Palette"
                  choices={PALETTES}
                  selected={settings.palette}
                  onSelect={changePalette}
                />
                <Choices
                  label="Color Vision"
                  choices={COLOR_VISION_MODES}
                  selected={settings.colorVision ?? 'normal'}
                  onSelect={(colorVision) => change({ colorVision })}
                />
                <Field label="Syntax Highlighting Theme">
                  <select
                    value={settings.syntaxTheme}
                    onChange={(e) => change({ syntaxTheme: e.target.value })}
                    className={SELECT_CLASS}
                  >
                    {getThemesForResolvedTheme(resolveThemePreference(settings.theme)).map(
                      (theme) => (
                        <option key={theme.id} value={theme.id}>
                          {theme.label}
                        </option>
                      ),
                    )}
                  </select>
                </Field>
              </div>
            )}

            {activeSection === 'review' && (
              <Choices
                label="Diff layout"
                choices={DIFF_MODES}
                selected={diffMode}
                onSelect={onDiffModeChange}
              />
            )}

            {activeSection === 'system' && (
              <div>
                <label htmlFor="auto-viewed-patterns" className={LABEL_CLASS}>
                  Auto-Mark Viewed Patterns
                </label>
                <p className="text-sm text-github-text-secondary mb-2">
                  Files matching these glob patterns are marked as Viewed automatically. Enter one
                  pattern per line.
                </p>
                <textarea
                  id="auto-viewed-patterns"
                  value={patterns}
                  onChange={(e) => changePatterns(e.target.value)}
                  rows={6}
                  spellCheck={false}
                  placeholder={'*.test.ts\n*.stories.tsx\nsrc/generated/**'}
                  className="w-full p-3 bg-github-bg-tertiary border border-github-border rounded text-github-text-primary text-sm font-mono"
                />
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between p-4 border-t border-github-border">
          <button
            onClick={handleReset}
            className="px-3 py-2 text-sm text-github-text-secondary hover:text-github-text-primary"
          >
            {activeSection === 'appearance' ? 'Reset Appearance Defaults' : 'Reset System Defaults'}
          </button>
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm bg-github-accent text-white rounded hover:opacity-90"
          >
            Close
          </button>
        </div>
      </div>
    </FloatingWindow>
  );
}
