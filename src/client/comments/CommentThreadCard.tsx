import { Check, ChevronDown, ChevronRight, Edit2, MessageSquare, X } from 'lucide-react';
import { createContext, useContext, useState, type MouseEvent, type ReactNode } from 'react';

import { CommentBodyRenderer } from '@/client/comments/CommentBodyRenderer';
import { CommentForm } from '@/client/comments/CommentForm';
import { firstLine, isAck, optionAnswer, type OptionAnswer } from '@/client/comments/threadState';
import { threadLocation } from '@/client/comments/threadTurn';
import type { ThreadProps } from '@/client/diff/diffChunkProps';
import type { AppearanceSettings } from '@/client/settings/appearanceSettings';
import { DeleteButton } from '@/client/shared/DeleteButton';
import type { CommentThread } from '@/client/types';
import type { Message } from '@/review/model';
import { isReviewer } from '@/utils/reviewProtocol';

const NESTED_CLASS = 'ml-4 border-l border-github-border pl-3';

const NewBadge = ({ className }: { className: string }) => (
  <span
    className={`inline-flex items-center rounded-full bg-github-accent px-2 font-semibold text-white ${className}`}
    title="Added since you last sent comments"
  >
    New
  </span>
);

type ThreadMessageItemProps = {
  thread: CommentThread;
  message: Message;
  showAuthorBadge: boolean;
  syntaxTheme?: AppearanceSettings['syntaxTheme'];
  onUpdateMessage: ThreadProps['onUpdateMessage'];
  onDelete?: () => void;
};

function ThreadMessageItem({
  thread,
  message,
  showAuthorBadge,
  syntaxTheme,
  onUpdateMessage,
  onDelete,
}: ThreadMessageItemProps) {
  const [isEditing, setIsEditing] = useState(false);
  const author = showAuthorBadge && message.author;
  const isNew = thread.newMessageIds?.includes(message.id);
  const canEdit = isReviewer(message.author);

  const handleSave = async (body: string) => {
    if (body !== message.body) await onUpdateMessage(thread.id, message.id, body);
    setIsEditing(false);
  };

  if (isEditing) {
    return (
      <CommentForm
        onSubmit={handleSave}
        onCancel={() => setIsEditing(false)}
        selectedCode={thread.codeContent}
        syntaxTheme={syntaxTheme}
        filename={thread.file}
        initialValue={message.body}
        embedded
        title="Edit comment"
        submitLabel="Save"
        placeholder="Edit your message..."
      />
    );
  }

  return (
    <div className="flex min-w-0 items-start gap-3">
      <div className="min-w-0 flex-1">
        {(author || isNew) && (
          <div className="mb-2 flex min-w-0 items-center gap-2 pr-2 text-xs text-github-text-secondary">
            {author && (
              <span className="inline-flex items-center rounded-full border border-github-border bg-github-bg-primary px-2 py-0.5 text-[11px] font-medium text-github-text-primary">
                {author}
              </span>
            )}
            {isNew && <NewBadge className="py-0.5 text-[11px]" />}
          </div>
        )}
        <CommentBodyRenderer
          body={message.body}
          originalCode={thread.codeContent}
          filename={thread.file}
          syntaxTheme={syntaxTheme}
        />
      </div>
      {(canEdit || onDelete) && (
        <div className="flex shrink-0 items-start gap-2 pt-0.5">
          {canEdit && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setIsEditing(true);
              }}
              className="rounded border border-github-border bg-github-bg-tertiary p-1.5 text-github-text-primary transition-all hover:bg-github-bg-primary"
              title="Edit message"
            >
              <Edit2 size={12} />
            </button>
          )}
          {onDelete && <DeleteButton label="Delete reply" onDelete={onDelete} />}
        </div>
      )}
    </div>
  );
}

type CommentThreadCardProps = ThreadProps & {
  thread: CommentThread;
  onClick?: (event: MouseEvent) => void;
  location?: string;
};

export const ThreadFooterContext = createContext<(thread: CommentThread) => ReactNode>(() => null);

function isAnswered(thread: CommentThread): boolean {
  const last = thread.messages.at(-1);
  return (
    thread.isUnsent === false &&
    last !== undefined &&
    isReviewer(thread.messages[0]?.author) &&
    !isReviewer(last.author) &&
    !optionAnswer(thread)
  );
}

export function CommentThreadCard({
  thread,
  showAuthorBadges = false,
  onRemoveThread,
  onReplyToThread,
  onRemoveMessage,
  onUpdateMessage,
  onClick,
  location,
  syntaxTheme,
}: CommentThreadCardProps) {
  const footer = useContext(ThreadFooterContext)(thread);
  const [writing, setWriting] = useState<'reply' | 'other' | null>(null);
  const [hasPickFailed, setHasPickFailed] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(() => isAnswered(thread));
  const [showAllReplies, setShowAllReplies] = useState(false);

  const [rootMessage, ...replies] = thread.messages;
  if (!rootMessage) return null;
  const hiddenReplies = showAllReplies || replies.length <= 3 ? 0 : replies.length - 2;
  const isAnswerSent = isReviewer(thread.messages.at(-1)?.author) && !thread.isUnsent;
  const answer = isAnswerSent ? undefined : optionAnswer(thread);
  const isDraft =
    thread.isUnsent === true && thread.messages.every((message) => isReviewer(message.author));
  const messageProps = {
    thread,
    showAuthorBadge: showAuthorBadges,
    syntaxTheme,
    onUpdateMessage,
  };

  const toggleCollapsed = (event: MouseEvent) => {
    event.stopPropagation();
    setIsCollapsed((prev) => !prev);
  };

  const sendAnswer = (body: string) =>
    answer?.answerId && answer.isPending
      ? onUpdateMessage(thread.id, answer.answerId, body)
      : onReplyToThread(thread.id, body);

  const handlePick = (letter: string) => {
    setWriting(null);
    if (answer?.chosen?.letter === letter && answer.isPending) return;
    setHasPickFailed(false);
    sendAnswer(letter).catch(() => setHasPickFailed(true));
  };

  return (
    <div
      id={`comment-thread-${thread.id}`}
      className={`rounded-md border border-github-border bg-github-bg-secondary p-3 shadow-sm transition-all ${
        onClick ? 'cursor-pointer hover:shadow-md' : ''
      }`}
      onClick={onClick}
    >
      <div className={`flex items-center justify-between gap-3 ${isCollapsed ? '' : 'mb-3'}`}>
        <div className="flex min-w-0 flex-1 items-center gap-2 text-xs text-github-text-secondary">
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-expanded={!isCollapsed}
            aria-label={isCollapsed ? 'Expand thread' : 'Collapse thread'}
            title={isCollapsed ? 'Expand thread' : 'Collapse thread'}
            className="shrink-0 rounded p-0.5 text-github-text-secondary transition-colors hover:bg-github-bg-primary hover:text-github-text-primary"
          >
            {isCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
          </button>
          <span
            className="font-mono px-1 py-0.5 rounded overflow-hidden text-ellipsis whitespace-nowrap"
            style={{
              backgroundColor: 'var(--color-yellow-path-bg)',
              color: 'var(--color-yellow-path-text)',
            }}
          >
            {location ?? thread.wasAt ?? threadLocation(thread)}
          </span>
          {thread.isNew && <NewBadge className="h-5 shrink-0 text-[10px]" />}
          {thread.isOutdated && (
            <span
              className="inline-flex h-5 shrink-0 items-center rounded-full border border-github-text-muted px-2 text-[10px] font-medium text-github-text-muted"
              title="Code has changed since this comment was made"
              aria-label="Outdated comment"
            >
              Outdated
            </span>
          )}
          {isCollapsed && (
            <button
              type="button"
              onClick={toggleCollapsed}
              className="flex min-w-0 flex-1 items-center gap-2 text-left"
              title="Expand thread"
            >
              <span className="min-w-0 flex-1 truncate text-github-text-secondary">
                {firstLine(rootMessage.body)}
              </span>
              <span
                className="inline-flex shrink-0 items-center gap-1 text-github-text-muted"
                aria-label={`${thread.messages.length} messages in thread`}
              >
                <MessageSquare size={12} />
                {thread.messages.length}
              </span>
            </button>
          )}
        </div>
        {isDraft ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRemoveThread(thread.id);
            }}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-github-border bg-github-bg-primary px-2 py-1 text-xs font-medium text-github-text-secondary transition-all hover:bg-github-bg-secondary"
            title="Remove thread"
            aria-label="Remove thread"
          >
            <X size={12} />
            Remove
          </button>
        ) : (
          <DeleteButton
            label="Delete thread"
            question={thread.messages.length > 1 ? 'Delete the whole thread?' : 'Delete?'}
            onDelete={() => onRemoveThread(thread.id)}
          />
        )}
      </div>

      {!isCollapsed && (
        <div className="space-y-3">
          <ThreadMessageItem message={rootMessage} {...messageProps} />

          {hiddenReplies > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowAllReplies(true);
              }}
              className="ml-4 border-l border-dashed border-github-border pl-3 text-xs text-github-accent hover:underline"
            >
              Show {hiddenReplies} earlier {hiddenReplies === 1 ? 'reply' : 'replies'}
            </button>
          )}

          {replies.slice(hiddenReplies).map((message) =>
            !isReviewer(message.author) && isAck(message.body) ? (
              <div
                key={message.id}
                className="ml-4 flex items-center gap-1 border-l border-github-border pl-3 text-xs text-github-text-muted"
              >
                <Check size={12} /> Acknowledged by {message.author || 'agent'}
                <span className="ml-auto">
                  <DeleteButton
                    label="Delete reply"
                    onDelete={() => onRemoveMessage(thread.id, message.id)}
                  />
                </span>
              </div>
            ) : (
              <div key={message.id} className={NESTED_CLASS}>
                <ThreadMessageItem
                  message={message}
                  {...messageProps}
                  onDelete={() => onRemoveMessage(thread.id, message.id)}
                />
              </div>
            ),
          )}

          {answer && (
            <div className={NESTED_CLASS}>
              <OptionButtons
                answer={answer}
                onPick={handlePick}
                onOther={() => setWriting('other')}
                isWritingOther={writing === 'other'}
              />
              {hasPickFailed && (
                <p role="alert" className="mt-1 text-xs text-github-danger">
                  Your answer didn't save. Try again.
                </p>
              )}
            </div>
          )}

          {footer}

          <div className={NESTED_CLASS} onClick={(event) => event.stopPropagation()}>
            {writing ? (
              <CommentForm
                onSubmit={async (body) => {
                  await (writing === 'other' ? sendAnswer(body) : onReplyToThread(thread.id, body));
                  setWriting(null);
                }}
                onCancel={() => setWriting(null)}
                selectedCode={thread.codeContent}
                syntaxTheme={syntaxTheme}
                filename={thread.file}
                embedded
                title="Reply to thread"
                submitLabel="Reply"
                placeholder={writing === 'other' ? 'Write your own answer...' : 'Write a reply...'}
              />
            ) : (
              <button
                type="button"
                data-reply-trigger="true"
                onFocus={() => setWriting('reply')}
                onClick={() => setWriting('reply')}
                className="w-full cursor-text rounded border border-github-border bg-github-bg-secondary px-3 py-1.5 text-left text-sm text-github-text-muted transition-colors hover:border-github-text-secondary"
              >
                Write a reply...
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function optionTone(isPicked: boolean, isRecommended: boolean) {
  if (isPicked) return 'border-github-accent bg-github-accent text-white';
  const border = isRecommended ? 'border-github-accent' : 'border-github-border';
  return `${border} bg-github-bg-primary text-github-text-primary hover:bg-github-bg-secondary`;
}

function OptionButtons({
  answer,
  onPick,
  onOther,
  isWritingOther = false,
}: {
  answer: OptionAnswer;
  onPick: (letter: string) => void;
  onOther: () => void;
  isWritingOther?: boolean;
}) {
  const isOther = isWritingOther || (answer.answerId !== undefined && !answer.chosen);
  return (
    <div
      role="group"
      aria-label="Answer"
      className="flex flex-wrap gap-1.5"
      onClick={(e) => e.stopPropagation()}
    >
      {answer.options.map((option, index) => {
        const picked = !isOther && answer.chosen?.letter === option.letter;
        const recommended = !isOther && !answer.chosen && index === 0;
        return (
          <button
            key={option.letter}
            type="button"
            aria-pressed={picked}
            onClick={() => onPick(option.letter)}
            title={option.label}
            className={`flex max-w-full items-center gap-1.5 truncate rounded-md border px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${optionTone(picked, recommended)} ${isOther ? 'opacity-50 hover:opacity-100' : ''}`}
          >
            {picked && <Check size={12} className="shrink-0" />}
            <span className="truncate">
              ({option.letter}) {option.label}
            </span>
          </button>
        );
      })}
      <button
        type="button"
        aria-pressed={isOther}
        onClick={onOther}
        className={`rounded-md border border-dashed px-2.5 py-1.5 text-left text-xs hover:bg-github-bg-secondary hover:text-github-text-primary ${
          isOther
            ? 'border-github-accent text-github-text-primary'
            : 'border-github-border text-github-text-secondary'
        }`}
      >
        Something else...
      </button>
      {answer.isPending && (
        <span className="self-center text-[11px] text-github-text-muted">
          Sends with your next send
        </span>
      )}
    </div>
  );
}
