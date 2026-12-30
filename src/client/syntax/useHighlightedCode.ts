import { useEffect, useState } from 'react';

import { loadPrismLanguage } from '@/client/syntax/languageLoader';
import Prism from '@/client/syntax/prism';

const DEFAULT_LANGUAGES = new Set([
  'markup',
  'html',
  'xml',
  'svg',
  'javascript',
  'js',
  'typescript',
  'ts',
  'jsx',
  'tsx',
  'css',
  'c',
  'cpp',
  'swift',
  'kotlin',
  'objectivec',
  'reason',
  'rust',
  'go',
  'graphql',
  'yaml',
  'yml',
  'json',
  'markdown',
  'md',
  'python',
  'py',
]);

export function useHighlightedCode(lang: string) {
  const [ready, setReady] = useState(
    () => DEFAULT_LANGUAGES.has(lang) || Boolean(Prism.languages[lang]),
  );

  useEffect(() => {
    if (ready) {
      return;
    }

    if (DEFAULT_LANGUAGES.has(lang)) {
      setReady(true);
      return;
    }

    loadPrismLanguage(lang)
      .then(() => {
        setReady(true);
      })
      .catch(() => {
        setReady(false);
      });
  }, [lang, ready]);

  const actualLang = ready ? lang : 'text';

  return { ready, actualLang };
}
