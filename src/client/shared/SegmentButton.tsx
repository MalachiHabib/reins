import type { LucideIcon } from 'lucide-react';

type SegmentButtonProps = {
  isSelected: boolean;
  label: string;
  title: string;
  Icon: LucideIcon;
  disabled?: boolean;
  onClick?: () => void;
};

export function SegmentButton({
  isSelected,
  label,
  title,
  Icon,
  disabled,
  onClick,
}: SegmentButtonProps) {
  return (
    <button
      type="button"
      aria-pressed={isSelected}
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        isSelected
          ? 'bg-github-bg-tertiary text-github-text-primary'
          : 'text-github-text-secondary enabled:hover:text-github-text-primary'
      }`}
    >
      <Icon size={14} />
      {label}
    </button>
  );
}
