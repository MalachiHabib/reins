import { Settings } from 'lucide-react';
import { type ChangeEvent, type ReactNode, useState } from 'react';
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

type Section = (typeof SECTIONS)[number]['id'];

const LABEL_CLASS = 'block text-sm font-medium text-github-text-primary mb-2';
const SELECT_CLASS =
  'w-full p-2 bg-github-bg-tertiary border border-github-border rounded text-github-text-primary text-sm';

export function SettingsModal({
  isOpen,
  onClose,
  settings,
  onSettingsChange,
  diffMode,
  onDiffModeChange,
}: SettingsModalProps) {
  const [patterns, setPatterns] = useState(formatAutoViewedPatterns(settings.autoViewedPatterns));
  const [activeSection, setActiveSection] = useState<Section>('appearance');
  useHotkeys('escape', onClose, { enabled: isOpen, enableOnFormTags: true });
  usePauseShortcuts(isOpen);

  if (!isOpen) {
    return null;
  }

  function change(patch: Partial<AppearanceSettings>): void {
    onSettingsChange({ ...settings, ...patch });
  }

  function changePatterns(text: string): void {
    setPatterns(text);
    change({ autoViewedPatterns: parseAutoViewedPatterns(text) });
  }

  function handleReset(): void {
    const { autoViewedPatterns, ...appearance } = DEFAULT_APPEARANCE_SETTINGS;
    if (activeSection === 'appearance') {
      change(appearance);
    } else {
      changePatterns(formatAutoViewedPatterns(autoViewedPatterns));
    }
  }

  const isAppearance = activeSection === 'appearance';
  const resetLabel = isAppearance ? 'Reset Appearance Defaults' : 'Reset System Defaults';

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
          <SectionList active={activeSection} onSelect={setActiveSection} />

          <div className="flex-1 p-6 overflow-y-auto">
            {isAppearance && <AppearanceFields settings={settings} onChange={change} />}

            {activeSection === 'review' && (
              <Choices
                label="Diff layout"
                choices={DIFF_MODES}
                selected={diffMode}
                onSelect={onDiffModeChange}
              />
            )}

            {activeSection === 'system' && (
              <PatternsField patterns={patterns} onChange={changePatterns} />
            )}
          </div>
        </div>

        <div className="flex items-center justify-between p-4 border-t border-github-border">
          <button
            onClick={handleReset}
            className="px-3 py-2 text-sm text-github-text-secondary hover:text-github-text-primary"
          >
            {resetLabel}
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

type SectionListProps = { active: Section; onSelect: (section: Section) => void };

function SectionList({ active, onSelect }: SectionListProps) {
  return (
    <nav aria-label="Settings sections" className="w-40 border-r border-github-border px-3 py-2">
      <div className="flex flex-col gap-1">
        {SECTIONS.map(({ id, label }) => {
          const isActive = id === active;
          const colors = isActive
            ? 'text-github-text-primary border-github-accent'
            : 'text-github-text-secondary border-transparent hover:text-github-text-primary';
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelect(id)}
              aria-pressed={isActive}
              className={`text-left px-3 py-2 text-sm font-medium transition-colors border-l-2 ${colors}`}
            >
              {label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

type AppearanceFieldsProps = {
  settings: AppearanceSettings;
  onChange: (patch: Partial<AppearanceSettings>) => void;
};

function AppearanceFields({ settings, onChange }: AppearanceFieldsProps) {
  const resolvedTheme = resolveThemePreference(settings.theme);
  const syntaxThemes = getThemesForResolvedTheme(resolvedTheme);

  function handleFontSize(event: ChangeEvent<HTMLInputElement>): void {
    onChange({ fontSize: Number.parseInt(event.target.value, 10) });
  }

  function handleFontFamily(event: ChangeEvent<HTMLSelectElement>): void {
    onChange({ fontFamily: event.target.value });
  }

  function handleTheme(theme: AppearanceSettings['theme']): void {
    onChange({ theme, syntaxTheme: syntaxThemeFor(settings, theme) });
  }

  function handlePalette(palette: Palette): void {
    onChange({ palette, syntaxTheme: getDefaultSyntaxTheme(resolvedTheme, palette) });
  }

  function handleColorVision(colorVision: ColorVisionMode): void {
    onChange({ colorVision });
  }

  function handleSyntaxTheme(event: ChangeEvent<HTMLSelectElement>): void {
    onChange({ syntaxTheme: event.target.value });
  }

  return (
    <div className="space-y-6">
      <Field label="Font Size">
        <div className="flex items-center gap-3">
          <input
            type="range"
            min="10"
            max="20"
            step="1"
            value={settings.fontSize}
            onChange={handleFontSize}
            className="flex-1 accent-github-accent"
          />
          <span className="text-sm text-github-text-secondary w-8 text-right">
            {settings.fontSize}px
          </span>
        </div>
      </Field>
      <Field label="Font Family">
        <select value={settings.fontFamily} onChange={handleFontFamily} className={SELECT_CLASS}>
          {FONT_FAMILIES.map((font) => (
            <option key={font.value} value={font.value}>
              {font.name}
            </option>
          ))}
        </select>
      </Field>
      <Choices label="Theme" choices={THEMES} selected={settings.theme} onSelect={handleTheme} />
      <Choices
        label="Palette"
        choices={PALETTES}
        selected={settings.palette}
        onSelect={handlePalette}
      />
      <Choices
        label="Color Vision"
        choices={COLOR_VISION_MODES}
        selected={settings.colorVision || 'normal'}
        onSelect={handleColorVision}
      />
      <Field label="Syntax Highlighting Theme">
        <select value={settings.syntaxTheme} onChange={handleSyntaxTheme} className={SELECT_CLASS}>
          {syntaxThemes.map((theme) => (
            <option key={theme.id} value={theme.id}>
              {theme.label}
            </option>
          ))}
        </select>
      </Field>
    </div>
  );
}

function syntaxThemeFor(settings: AppearanceSettings, theme: AppearanceSettings['theme']): string {
  const resolvedTheme = resolveThemePreference(theme);
  if (isSyntaxThemeForResolvedTheme(settings.syntaxTheme, resolvedTheme)) {
    return settings.syntaxTheme;
  }
  return getDefaultSyntaxTheme(resolvedTheme, settings.palette);
}

type PatternsFieldProps = { patterns: string; onChange: (text: string) => void };

function PatternsField({ patterns, onChange }: PatternsFieldProps) {
  function handleChange(event: ChangeEvent<HTMLTextAreaElement>): void {
    onChange(event.target.value);
  }

  return (
    <div>
      <label htmlFor="auto-viewed-patterns" className={LABEL_CLASS}>
        Auto-Mark Viewed Patterns
      </label>
      <p className="text-sm text-github-text-secondary mb-2">
        Files matching these glob patterns are marked as Viewed automatically. Enter one pattern per
        line.
      </p>
      <textarea
        id="auto-viewed-patterns"
        value={patterns}
        onChange={handleChange}
        rows={6}
        spellCheck={false}
        placeholder={'*.test.ts\n*.stories.tsx\nsrc/generated/**'}
        className="w-full p-3 bg-github-bg-tertiary border border-github-border rounded text-github-text-primary text-sm font-mono"
      />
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
        {choices.map((choice) => (
          <ChoiceButton
            key={choice.id}
            choice={choice}
            isSelected={choice.id === selected}
            onSelect={onSelect}
          />
        ))}
      </div>
    </Field>
  );
}

type ChoiceButtonProps<T extends string> = {
  choice: Choice<T>;
  isSelected: boolean;
  onSelect: (id: T) => void;
};

function ChoiceButton<T extends string>({ choice, isSelected, onSelect }: ChoiceButtonProps<T>) {
  const colors = isSelected
    ? 'bg-github-accent text-white border-github-accent'
    : 'bg-github-bg-tertiary text-github-text-secondary border-github-border hover:text-github-text-primary';

  function handleClick(): void {
    onSelect(choice.id);
  }

  const button = (
    <button
      type="button"
      onClick={handleClick}
      aria-pressed={isSelected}
      className={`px-3 py-2 text-sm rounded border transition-colors ${colors}`}
    >
      {choice.label}
    </button>
  );

  if (choice.tooltip === undefined) {
    return button;
  }
  return <Tooltip content={choice.tooltip}>{button}</Tooltip>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <label className={LABEL_CLASS}>{label}</label>
      {children}
    </div>
  );
}
