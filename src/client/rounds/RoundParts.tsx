import type { Message } from '@/review/model';
import type { ThreadHistory, ThreadSegment } from '@/client/rounds/rounds';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import type { DiffChunk, DiffLine } from '@/types/diff';
import { LINE_MARK } from '@/client/rounds/AskCode';
import { viewsOf } from '@/client/widgets/diagramEvents';

export const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

export const PURPLE = 'text-[#a371f7]';

export const firstLine = (messages: Message[]) =>
  (messages[0]?.body ?? '').replaceAll(/[`*_>#]/g, '').split('\n')[0] ?? '';

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-github-border bg-github-bg-primary px-1 font-mono text-[10px] leading-4 text-github-text-secondary">
      {children}
    </kbd>
  );
}

const segmentLabel = (round: number) => (round === 0 ? 'Before you sent it' : `Round ${round}`);

function Fact({ children }: { children: ReactNode }) {
  return (
    <span
      className="font-mono text-[11px] text-github-text-secondary"
      title="Worked out by reins from the code"
    >
      {children}
    </span>
  );
}

const CHUNK_TONE: Record<DiffLine['type'], string> = {
  add: 'bg-green-500/10',
  delete: 'bg-red-500/10',
  normal: '',
};

function patchTone(line: string) {
  if (line.startsWith('@@')) {
    return 'text-github-text-muted';
  }
  if (line.startsWith('+')) {
    return 'bg-green-500/10 text-green-700 dark:text-green-400';
  }
  if (line.startsWith('-')) {
    return 'bg-red-500/10 text-red-700 dark:text-red-400';
  }
  return 'text-github-text-secondary';
}

function ChunksView({ chunks }: { chunks: DiffChunk[] }) {
  return (
    <div className="overflow-x-auto rounded border border-github-border font-mono text-[12px] leading-5">
      {chunks.map((chunk, index) => (
        <div key={chunk.header}>
          {index > 0 && (
            <div className="border-y border-github-border bg-github-bg-tertiary px-2 text-[11px] text-github-text-muted">
              ⋯
            </div>
          )}
          {chunk.lines.map((line, lineIndex) => (
            <div key={lineIndex} className={`flex ${CHUNK_TONE[line.type]}`}>
              <span className="w-10 shrink-0 select-none pr-2 text-right text-github-text-muted">
                {line.oldLineNumber ?? ''}
              </span>
              <span className="w-10 shrink-0 select-none pr-2 text-right text-github-text-muted">
                {line.newLineNumber ?? ''}
              </span>
              <span
                className={`w-4 shrink-0 select-none ${line.type === 'add' ? 'text-green-600' : 'text-red-500'}`}
              >
                {LINE_MARK[line.type]}
              </span>
              <span className="whitespace-pre pr-4 text-github-text-primary">{line.content}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function PatchView({ patch }: { patch: string }) {
  return (
    <pre className="overflow-x-auto rounded border border-github-border bg-github-bg-secondary py-1 font-mono text-[11px] leading-4">
      {patch.split('\n').map((line, index) => (
        <div key={index} className={`px-2 ${patchTone(line)}`}>
          {line || ' '}
        </div>
      ))}
    </pre>
  );
}

function SegmentRow({ segment, open }: { segment: ThreadSegment; open?: boolean }) {
  const [isOpen, setIsOpen] = useState(open ?? false);
  return (
    <div>
      <button
        type="button"
        onClick={() => setIsOpen((value) => !value)}
        aria-expanded={isOpen}
        className="flex items-center gap-1.5 text-left hover:text-github-text-primary"
      >
        {isOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
        <Fact>
          {segmentLabel(segment.round)} · <span className="text-green-600">+{segment.added}</span>{' '}
          <span className="text-red-500">−{segment.removed}</span>
        </Fact>
      </button>
      {isOpen && (
        <div className="mt-1">
          {segment.chunks && segment.chunks.length > 0 ? (
            <ChunksView chunks={segment.chunks} />
          ) : (
            <PatchView patch={segment.patch} />
          )}
        </div>
      )}
    </div>
  );
}

function ThreadChanges({
  history,
  only,
  open,
}: {
  history: ThreadHistory | undefined;
  only?: number;
  open?: boolean;
}) {
  const segments = (history?.segments ?? []).filter((s) => only === undefined || s.round === only);
  if (segments.length === 0) {
    return null;
  }
  return (
    <div className="space-y-1">
      {segments.map((segment) => (
        <SegmentRow key={segment.round} segment={segment} open={open} />
      ))}
    </div>
  );
}

export function ThreadChangesFooter({
  history,
  only,
}: {
  history: ThreadHistory | undefined;
  only?: number;
}) {
  if (!history) {
    return null;
  }
  return (
    <div className="ml-4 pl-3 pt-1">
      <ThreadChanges history={history} only={only} open={only !== undefined} />
    </div>
  );
}

export function viewIdsOf(source: string | undefined): ReadonlySet<string> {
  return new Set(source ? viewsOf(source).keys() : []);
}
