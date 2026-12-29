import type { ThreadHistory } from '@/client/rounds/rounds';
import { Check, CircleDashed, Equal, GitCompare, MessageSquare, Reply, Trash2 } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';

import {
  askPlace,
  type Ask,
  type AskMark,
  type AskOutcome,
  type FollowUp,
} from '@/client/rounds/askReview';

import { firstLine, Kbd } from '@/client/rounds/RoundParts';

const OUTCOMES: Record<AskOutcome, { icon: typeof Check; tone: string; short: string }> = {
  changed: { icon: GitCompare, tone: 'text-github-accent', short: 'changed' },
  unchanged: { icon: Equal, tone: 'text-github-text-muted', short: 'nothing changed' },
  removed: { icon: Trash2, tone: 'text-github-danger', short: 'lines removed' },
  silent: { icon: CircleDashed, tone: 'text-github-warning', short: 'no reply' },
  answered: { icon: MessageSquare, tone: 'text-github-text-secondary', short: 'answered' },
};

const rowTone = (isCurrent: boolean) =>
  isCurrent
    ? 'bg-github-bg-primary shadow-[inset_2px_0_var(--color-github-accent)] ring-1 ring-github-border'
    : 'hover:bg-github-bg-tertiary';

type RailAskProps = {
  ask: Ask;
  index: number;
  n: number;
  history: ThreadHistory | undefined;
  isCurrent: boolean;
  mark: AskMark | undefined;
  followUp: FollowUp | undefined;
  onClick: () => void;
};

export function RailAsk({
  ask,
  index,
  n,
  history,
  isCurrent,
  mark,
  followUp,
  onClick,
}: RailAskProps) {
  const { icon: Icon, tone, short } = OUTCOMES[ask.outcome];
  const place = askPlace(ask.part.thread.file, history, n, true);
  const settled = mark !== undefined || followUp !== undefined;
  const settledAs = followUp || mark === 'follow' ? 'follow' : 'ok';
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        aria-current={isCurrent ? 'true' : undefined}
        className={`group flex w-full items-start gap-2 rounded-md px-2.5 text-left transition-colors ${settled ? 'py-1' : 'py-2'} ${rowTone(isCurrent)}`}
      >
        <span className="mt-0.5 shrink-0" title={short}>
          {!settled && <Icon size={13} className={tone} />}
          {settled && settledAs === 'ok' && <Check size={13} className="text-github-accent" />}
          {settled && settledAs === 'follow' && <Reply size={13} className="text-github-warning" />}
        </span>
        <span className="min-w-0 flex-1">
          <span
            className={`block text-[13px] leading-[18px] ${
              settled ? 'truncate text-github-text-muted' : 'line-clamp-2 text-github-text-primary'
            }`}
          >
            <span className="mr-1 text-github-text-muted">{index + 1}.</span>
            {firstLine(ask.part.sent)}
          </span>
          {!settled && (
            <span className="mt-0.5 block truncate font-mono text-[10.5px] text-github-text-muted">
              {place.text.split(' · ')[0]}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

export function RailItem({
  isCurrent,
  onClick,
  icon,
  label,
}: {
  isCurrent: boolean;
  onClick: () => void;
  icon: ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={isCurrent ? 'true' : undefined}
      className={`flex w-full items-start gap-2 rounded-md px-2.5 py-1.5 text-left ${rowTone(isCurrent)}`}
    >
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] text-github-text-primary">{label}</span>
      </span>
    </button>
  );
}

const KEY_HINTS = [
  { keys: ['j', 'k'], does: 'move' },
  { keys: ['y'], does: 'looks right' },
  { keys: ['f'], does: 'follow up' },
  { keys: ['space'], does: 'whole file' },
  { keys: ['d'], does: 'look closer' },
  { keys: ['[', ']'], does: 'rounds' },
  { keys: ['?'], does: 'all keys' },
];

export function KeyHints() {
  return (
    <div className="flex flex-wrap gap-x-2.5 gap-y-1 border-t border-github-border px-4 py-2 text-[10.5px] text-github-text-muted">
      {KEY_HINTS.map(({ keys, does }) => (
        <span key={does}>
          {keys.map((key) => (
            <Fragment key={key}>
              <Kbd>{key}</Kbd>{' '}
            </Fragment>
          ))}
          {does}
        </span>
      ))}
    </div>
  );
}
