import { ArrowDownFromLine, ArrowUpFromLine, Loader2, UnfoldVertical } from 'lucide-react';
import { memo, type ReactElement } from 'react';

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

type ExpandAction = {
  onClick: (() => void) | undefined;
  label: string;
  icon: ReactElement;
};

export const ExpandButton = memo(function ExpandButton(props: ExpandButtonProps) {
  const { hiddenLines, isLoading = false } = props;
  if (hiddenLines <= 0) {
    return null;
  }

  const actions = getActions(props);
  const unit = hiddenLines === 1 ? 'line' : 'lines';

  return (
    <div className="grid w-full grid-cols-[var(--line-number-width)_1fr] border-l border-r border-github-border bg-github-bg-tertiary text-sm">
      <div className="flex flex-col items-stretch justify-center gap-0.5 border-r border-github-border">
        {isLoading && (
          <Loader2
            size={14}
            className="animate-spin text-github-text-muted self-center"
            aria-hidden="true"
          />
        )}
        {!isLoading &&
          actions.map(({ onClick, label, icon }) => (
            <button
              key={label}
              type="button"
              onClick={onClick}
              disabled={onClick === undefined}
              className="flex flex-1 w-full items-center justify-center py-1 text-github-text-primary hover:bg-github-bg-secondary hover:text-github-text-muted transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
              title={label}
              aria-label={label}
            >
              {icon}
            </button>
          ))}
      </div>
      <div className="flex items-center justify-start px-3 py-1.5 font-mono text-github-text-muted select-none">
        {hiddenLines} {unit}
      </div>
    </div>
  );
});

function getActions(props: ExpandButtonProps): ExpandAction[] {
  if (props.canExpand === false) {
    return [];
  }

  if (props.hiddenLines <= DEFAULT_EXPAND_COUNT) {
    return [
      {
        onClick: props.onExpandAll,
        label: `Expand all ${props.hiddenLines} hidden lines`,
        icon: <UnfoldVertical size={16} aria-hidden="true" />,
      },
    ];
  }

  const up = {
    onClick: props.onExpandUp,
    label: `Expand ${DEFAULT_EXPAND_COUNT} hidden lines above`,
    icon: <ArrowUpFromLine size={12} aria-hidden="true" className="translate-y-0.5" />,
  };
  const down = {
    onClick: props.onExpandDown,
    label: `Expand ${DEFAULT_EXPAND_COUNT} hidden lines below`,
    icon: <ArrowDownFromLine size={12} aria-hidden="true" className="-translate-y-0.5" />,
  };

  if (props.direction === 'up') {
    return [up];
  }
  if (props.direction === 'down') {
    return [down];
  }
  return [up, down];
}
