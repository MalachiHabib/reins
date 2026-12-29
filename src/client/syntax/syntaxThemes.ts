import { type PrismTheme, themes } from 'prism-react-renderer';

import { zedGruvboxDark, zedGruvboxLight } from '@/client/settings/zedPalette';

const THEMES: Record<string, PrismTheme> = {
  github: themes.github,
  vsLight: themes.vsLight,
  oneLight: themes.oneLight,
  gruvboxMaterialLight: themes.gruvboxMaterialLight,
  nightOwlLight: themes.nightOwlLight,
  vsDark: themes.vsDark,
  oneDark: themes.oneDark,
  gruvboxMaterialDark: themes.gruvboxMaterialDark,
  nightOwl: themes.nightOwl,
  dracula: themes.dracula,
  okaidia: themes.okaidia,
  zedGruvboxLight,
  zedGruvboxDark,
};

export function getSyntaxTheme(syntaxTheme: string): PrismTheme {
  const theme = THEMES[syntaxTheme];
  if (theme === undefined) {
    return removeBackgrounds(themes.vsDark);
  }
  return removeBackgrounds(theme);
}

function removeBackgrounds(theme: PrismTheme): PrismTheme {
  return {
    ...theme,
    styles: theme.styles.map((entry) => ({
      ...entry,
      style: { ...entry.style, background: undefined, backgroundColor: undefined },
    })),
  };
}
