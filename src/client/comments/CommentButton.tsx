import { MessageSquare } from 'lucide-react';
import { memo, type MouseEvent } from 'react';

export const YELLOW_BUTTON_CLASS =
  'border border-(--color-yellow-btn-border) bg-(--color-yellow-btn-bg) text-(--color-yellow-btn-text) enabled:hover:border-(--color-yellow-btn-hover-border) enabled:hover:bg-(--color-yellow-btn-hover-bg)';

type CommentButtonProps = {
  onMouseDown: (event: MouseEvent<HTMLButtonElement>) => void;
  title?: string;
};

export const CommentButton = memo(function CommentButton({
  onMouseDown,
  title = 'Add a comment',
}: CommentButtonProps) {
  return (
    <button
      type="button"
      className={`absolute -right-2 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded transition-all duration-150 hover:scale-110 z-10 ${YELLOW_BUTTON_CLASS}`}
      data-comment-button="true"
      onMouseDown={onMouseDown}
      onClick={(event) => event.stopPropagation()}
      title={title}
    >
      <MessageSquare className="w-4 h-4" />
    </button>
  );
});
