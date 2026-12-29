import type { AppearanceSettings } from '@/client/settings/appearanceSettings';
import { LineText } from '@/client/diff/LineText';
import type { DiffSegment } from '@/client/diff/wordLevelDiff';
import { useFileLevelTokensLookup } from '@/client/syntax/FileLevelTokensContext';
import type { DiffLine } from '@/types/diff';

type DiffCodeLineProps = {
  line: DiffLine;
  syntaxTheme?: AppearanceSettings['syntaxTheme'];
  filename?: string;
  diffSegments?: DiffSegment[];
  showPrefixBorder?: boolean;
  hidePrefix?: boolean;
};

const PREFIX: Record<DiffLine['type'], { sign: string; className: string }> = {
  add: { sign: '+', className: 'text-diff-addition-text bg-diff-addition-bg' },
  delete: { sign: '-', className: 'text-github-danger bg-diff-deletion-bg' },
  normal: { sign: ' ', className: 'text-github-text-muted bg-github-bg-secondary' },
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
  const isOldLine = line.type === 'delete' || line.newLineNumber === undefined;
  const { sign, className } = PREFIX[line.type];

  return (
    <div className="flex items-center relative min-h-[16px]">
      {!hidePrefix && (
        <span
          className={`w-5 text-center flex-shrink-0 ${showPrefixBorder ? 'border-r border-github-border' : ''} ${className}`}
        >
          {sign}
        </span>
      )}
      <LineText
        content={line.content}
        lineNumber={isOldLine ? line.oldLineNumber : line.newLineNumber}
        getTokens={isOldLine ? getOldTokens : getNewTokens}
        segments={diffSegments}
        className="flex-1 px-3"
        syntaxTheme={syntaxTheme}
        filename={filename}
      />
    </div>
  );
}
