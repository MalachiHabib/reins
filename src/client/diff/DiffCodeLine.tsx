import type { DiffLine, ExpandedLine } from '@/types/diff';
import { useFileLevelTokensLookup } from '@/client/syntax/FileLevelTokensContext';
import type { DiffSegment } from '@/client/diff/wordLevelDiff';

import { EnhancedPrismSyntaxHighlighter } from '@/client/syntax/EnhancedPrismSyntaxHighlighter';
import type { AppearanceSettings } from '@/client/settings/appearanceSettings';
import { WordLevelDiffHighlighter } from '@/client/diff/WordLevelDiffHighlighter';

type DiffCodeLineProps = {
  line: Pick<DiffLine | ExpandedLine, 'type' | 'content' | 'oldLineNumber' | 'newLineNumber'>;
  syntaxTheme?: AppearanceSettings['syntaxTheme'];
  filename?: string;
  diffSegments?: DiffSegment[];
  showPrefixBorder?: boolean;
  hidePrefix?: boolean;
};

const getLinePrefix = (type: DiffLine['type']) => {
  switch (type) {
    case 'add':
      return '+';
    case 'delete':
      return '-';
    case 'normal':
      return ' ';
  }
};

const getPrefixClass = (type: DiffLine['type']) => {
  switch (type) {
    case 'add':
      return 'text-diff-addition-text bg-diff-addition-bg';
    case 'delete':
      return 'text-github-danger bg-diff-deletion-bg';
    case 'normal':
      return 'text-github-text-muted bg-github-bg-secondary';
  }
};

export function DiffCodeLine({
  line,
  syntaxTheme,
  filename,
  diffSegments,
  showPrefixBorder = true,
  hidePrefix = false,
}: DiffCodeLineProps) {
  const { getOldTokens, getNewTokens } = useFileLevelTokensLookup();
  const getPrecomputedTokens = () => {
    const oldSideTokens =
      line.oldLineNumber == null ? null : (getOldTokens?.(line.oldLineNumber) ?? null);
    if (line.type === 'delete') {
      return oldSideTokens ? [oldSideTokens] : null;
    }
    const lineTokens =
      line.newLineNumber == null ? oldSideTokens : (getNewTokens?.(line.newLineNumber) ?? null);
    return lineTokens ? [lineTokens] : null;
  };

  return (
    <div className="flex items-center relative min-h-[16px]">
      {!hidePrefix && (
        <span
          className={`w-5 text-center flex-shrink-0 ${showPrefixBorder ? 'border-r border-github-border' : ''} ${getPrefixClass(
            line.type,
          )}`}
        >
          {getLinePrefix(line.type)}
        </span>
      )}
      {diffSegments ? (
        <WordLevelDiffHighlighter
          segments={diffSegments}
          className="flex-1 px-3 text-github-text-primary whitespace-pre-wrap break-all overflow-wrap-break-word select-text"
        />
      ) : (
        <EnhancedPrismSyntaxHighlighter
          code={line.content}
          className="flex-1 px-3 text-github-text-primary whitespace-pre-wrap break-all overflow-wrap-break-word select-text [&_pre]:m-0 [&_pre]:p-0 [&_pre]:!bg-transparent [&_pre]:font-inherit [&_pre]:text-inherit [&_pre]:leading-inherit [&_code]:!bg-transparent [&_code]:font-inherit [&_code]:text-inherit [&_code]:leading-inherit"
          syntaxTheme={syntaxTheme}
          filename={filename}
          precomputedTokens={getPrecomputedTokens()}
        />
      )}
    </div>
  );
}
