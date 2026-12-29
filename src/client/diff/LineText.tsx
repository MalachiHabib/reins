import type { DiffSegment } from '@/client/diff/wordLevelDiff';
import { WordLevelDiffHighlighter } from '@/client/diff/WordLevelDiffHighlighter';
import type { AppearanceSettings } from '@/client/settings/appearanceSettings';
import { EnhancedPrismSyntaxHighlighter } from '@/client/syntax/EnhancedPrismSyntaxHighlighter';
import type { FileLevelTokens } from '@/client/syntax/useFileLevelTokens';

const TEXT_CLASS =
  'text-github-text-primary whitespace-pre-wrap break-all overflow-wrap-break-word select-text';
const PLAIN_CODE_CLASS =
  '[&_pre]:m-0 [&_pre]:p-0 [&_pre]:!bg-transparent [&_pre]:font-inherit [&_pre]:text-inherit [&_pre]:leading-inherit [&_code]:!bg-transparent [&_code]:font-inherit [&_code]:text-inherit [&_code]:leading-inherit';

type LineTextProps = {
  content: string;
  lineNumber: number | undefined;
  getTokens: FileLevelTokens['getOldTokens'];
  segments?: DiffSegment[];
  className: string;
  syntaxTheme?: AppearanceSettings['syntaxTheme'];
  filename?: string;
};

export function LineText({
  content,
  lineNumber,
  getTokens,
  segments,
  className,
  syntaxTheme,
  filename,
}: LineTextProps) {
  if (segments) {
    return (
      <WordLevelDiffHighlighter segments={segments} className={`${className} ${TEXT_CLASS}`} />
    );
  }

  const tokens = lineNumber === undefined ? null : getTokens?.(lineNumber);
  return (
    <EnhancedPrismSyntaxHighlighter
      code={content}
      className={`${className} ${TEXT_CLASS} ${PLAIN_CODE_CLASS}`}
      syntaxTheme={syntaxTheme}
      filename={filename}
      precomputedTokens={tokens ? [tokens] : null}
    />
  );
}
