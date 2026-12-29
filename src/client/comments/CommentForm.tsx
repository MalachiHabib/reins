import { ScanSearch } from 'lucide-react';
import React, { useState } from 'react';

import { YELLOW_BUTTON_CLASS } from '@/client/comments/CommentButton';
import { CommentBodyRenderer } from '@/client/comments/CommentBodyRenderer';
import type { AppearanceSettings } from '@/client/settings/appearanceSettings';
import { hasSuggestionBlock } from '@/utils/suggestionUtils';

type CommentFormProps = {
  onSubmit: (body: string) => Promise<void>;
  onCancel: () => void;
  onLook?: (question: string) => void;
  selectedCode?: string;
  syntaxTheme?: AppearanceSettings['syntaxTheme'];
  filename?: string;
  initialValue?: string;
  embedded?: boolean;
  title?: string;
  submitLabel?: string;
  placeholder?: string;
};

const MODES = [
  { id: 'edit', label: 'Edit' },
  { id: 'preview', label: 'Preview' },
] as const;

export function CommentForm({
  onSubmit,
  onCancel,
  onLook,
  selectedCode,
  syntaxTheme,
  filename,
  initialValue = '',
  embedded = false,
  title = 'Add a comment',
  submitLabel = 'Add comment',
  placeholder = 'Leave a comment...',
}: CommentFormProps) {
  const [body, setBody] = useState(initialValue);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const [hasTriedEscape, setHasTriedEscape] = useState(false);
  const [mode, setMode] = useState<(typeof MODES)[number]['id']>('edit');
  const hasSuggestion = hasSuggestionBlock(body);

  const isUntouched = !body.trim() || body.trim() === initialValue.trim();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!body.trim()) return;

    setIsSubmitting(true);
    setHasFailed(false);
    try {
      await onSubmit(body.trim());
      setBody('');
      setMode('edit');
    } catch (error) {
      console.error('Failed to submit comment:', error);
      setHasFailed(true);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      void handleSubmit(e);
    } else if (e.key === 'Escape') {
      if (isUntouched) {
        onCancel();
        return;
      }
      e.stopPropagation();
      setHasTriedEscape(true);
    }
  };

  return (
    <form
      className={
        embedded
          ? 'bg-transparent'
          : 'm-2 mx-3 rounded-md border border-yellow-600/50 border-l-4 border-l-yellow-400 bg-github-bg-tertiary p-3'
      }
      onSubmit={handleSubmit}
      onClick={(e) => e.stopPropagation()}
      data-empty={!body.trim()}
    >
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-medium" style={{ color: 'var(--color-yellow-path-text)' }}>
          {title}
        </span>
        {hasSuggestion && (
          <div className="flex items-center border border-github-border rounded-md overflow-hidden">
            {MODES.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => setMode(id)}
                className={`text-xs px-2.5 py-1.5 border-github-border not-first:border-l ${
                  mode === id
                    ? 'bg-github-bg-tertiary text-github-text-primary'
                    : 'bg-github-bg-secondary text-github-text-secondary'
                } transition-colors`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {hasSuggestion && mode === 'preview' ? (
        <div className="min-h-[60px] mb-2 bg-github-bg-secondary border border-github-border rounded px-3 py-2">
          <CommentBodyRenderer
            body={body}
            originalCode={selectedCode}
            filename={filename}
            syntaxTheme={syntaxTheme}
          />
        </div>
      ) : (
        <textarea
          className="w-full min-h-[60px] mb-2 resize-y bg-github-bg-secondary border border-github-border rounded px-3 py-2 text-github-text-primary text-sm leading-6 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/30 focus:min-h-[80px] disabled:opacity-50"
          value={body}
          onChange={(e) => {
            setBody(e.target.value);
            setHasTriedEscape(false);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          rows={Math.max(3, body.split('\n').length)}
          autoFocus
          disabled={isSubmitting}
        />
      )}

      {hasTriedEscape && !isUntouched && (
        <p role="status" className="mb-2 text-xs text-github-text-secondary">
          Your text is still here. Press Cancel to discard it.
        </p>
      )}

      {hasFailed && (
        <p role="alert" className="mb-2 text-xs text-github-danger">
          That didn't save. Your text is still here: check that reins is running, then try again.
        </p>
      )}

      <div className="flex gap-2 justify-end">
        {onLook && (
          <button
            type="button"
            onClick={() => {
              onLook(body.trim());
              onCancel();
            }}
            title="Chat with the agent about this code now. Anything you've typed is sent as your question."
            className="mr-auto flex items-center gap-1.5 text-xs px-2 py-1.5 rounded text-[#a371f7] hover:bg-[#a371f7]/15"
          >
            <ScanSearch size={14} /> Look closer
          </button>
        )}
        <button
          type="button"
          data-comment-cancel="true"
          onClick={onCancel}
          className="text-xs px-3 py-1.5 bg-github-bg-tertiary text-github-text-primary border border-github-border rounded hover:opacity-80 transition-all disabled:opacity-50"
          disabled={isSubmitting}
        >
          Cancel
        </button>
        <button
          type="submit"
          className={`text-xs px-3 py-1.5 rounded transition-all disabled:opacity-50 ${YELLOW_BUTTON_CLASS}`}
          disabled={!body.trim() || isSubmitting}
        >
          {isSubmitting ? 'Submitting...' : submitLabel}
        </button>
      </div>
    </form>
  );
}
