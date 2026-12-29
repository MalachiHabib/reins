import { ArrowDownFromLine, ArrowUpFromLine, Loader2, UnfoldVertical } from 'lucide-react';
import { memo } from 'react';

const DEFAULT_EXPAND_COUNT = 20;

type ExpandButtonProps = {
  direction: 'up' | 'down' | 'both';
  hiddenLines: number;
  onExpandUp?: () => void;
  onExpandDown?: () => void;
  onExpandAll?: () => void;
  isLoading?: boolean;
  canExpand?: boolean;
};

export const ExpandButton = memo(function ExpandButton({
  direction,
  hiddenLines,
  onExpandUp,
  onExpandDown,
  onExpandAll,
  isLoading = false,
  canExpand = true,
}: ExpandButtonProps) {
  if (hiddenLines <= 0) return null;

  const isAllAtOnce = hiddenLines <= DEFAULT_EXPAND_COUNT;
  const actions = [
    {
      isShown: isAllAtOnce,
      onClick: onExpandAll,
      label: `Expand all ${hiddenLines} hidden lines`,
      icon: <UnfoldVertical size={16} aria-hidden="true" />,
    },
    {
      isShown: !isAllAtOnce && direction !== 'down',
      onClick: onExpandUp,
      label: `Expand ${DEFAULT_EXPAND_COUNT} hidden lines above`,
      icon: <ArrowUpFromLine size={12} aria-hidden="true" className="translate-y-0.5" />,
    },
    {
      isShown: !isAllAtOnce && direction !== 'up',
      onClick: onExpandDown,
      label: `Expand ${DEFAULT_EXPAND_COUNT} hidden lines below`,
      icon: <ArrowDownFromLine size={12} aria-hidden="true" className="-translate-y-0.5" />,
    },
  ].filter(({ isShown }) => canExpand && isShown);

  return (
    <div className="grid w-full grid-cols-[var(--line-number-width)_1fr] border-l border-r border-github-border bg-github-bg-tertiary text-sm">
      <div className="flex flex-col items-stretch justify-center gap-0.5 border-r border-github-border">
        {isLoading ? (
          <Loader2
            size={14}
            className="animate-spin text-github-text-muted self-center"
            aria-hidden="true"
          />
        ) : (
          actions.map(({ onClick, label, icon }) => (
            <button
              key={label}
              type="button"
              onClick={onClick}
              disabled={!onClick}
              className="flex flex-1 w-full items-center justify-center py-1 text-github-text-primary hover:bg-github-bg-secondary hover:text-github-text-muted transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
              title={label}
              aria-label={label}
            >
              {icon}
            </button>
          ))
        )}
      </div>
      <div className="flex items-center justify-start px-3 py-1.5 font-mono text-github-text-muted select-none">
        {hiddenLines} {hiddenLines === 1 ? 'line' : 'lines'}
      </div>
    </div>
  );
});
