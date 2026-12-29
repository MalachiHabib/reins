import { lineSpan } from '@/utils/lineSpan';
import type {
  RoundContent,
  RoundThread,
  ThreadHistory,
  ThreadSegment,
} from '@/client/rounds/rounds';
import { WHOLE_REVIEW } from '@/review/comments';
import { diffLines } from 'diff';

import type { DiffChunk, DiffLine } from '@/types/diff';
import { codeChunk, splitFileLines } from '@/client/diff/fileView';
import { changeRunAt } from '@/client/diff/sideBySideLines';
import { optionAnswer } from '@/client/comments/threadState';

export type AskOutcome = 'changed' | 'unchanged' | 'removed' | 'silent' | 'answered';

export type Ask = {
  part: RoundThread;
  outcome: AskOutcome;
  added: number;
  removed: number;
};

export type AskMark = 'ok' | 'follow';

const isGeneral = (part: RoundThread) => part.thread.file === WHOLE_REVIEW;

export function askOutcome(
  part: RoundThread,
  history: ThreadHistory | undefined,
  n: number,
): Omit<Ask, 'part'> {
  const answered = part.replies.length > 0;
  if (isGeneral(part)) return { outcome: answered ? 'answered' : 'silent', added: 0, removed: 0 };
  const segment = history?.segments.find((s) => s.round === n);
  const added = segment?.added ?? 0;
  const removed = segment?.removed ?? 0;
  if (history?.removedIn === n) return { outcome: 'removed', added, removed };
  if (added + removed > 0) return { outcome: 'changed', added, removed };
  return { outcome: answered ? 'unchanged' : 'silent', added, removed };
}

export function asksOf(content: RoundContent, histories: Record<string, ThreadHistory>): Ask[] {
  const line = (part: RoundThread) =>
    histories[part.thread.id]?.at[content.round.n]?.start ?? lineSpan(part.thread.line)[0];
  const files = [...content.threads].toSorted(
    (a, b) => a.thread.file.localeCompare(b.thread.file) || line(a) - line(b),
  );
  return [...content.general, ...files]
    .filter((part) => part.sent.length > 0)
    .map((part) => ({ part, ...askOutcome(part, histories[part.thread.id], content.round.n) }));
}

const span = (range: { start: number; end: number }) =>
  range.start === range.end ? `${range.start}` : `${range.start}–${range.end}`;

export function askPlace(
  file: string,
  history: ThreadHistory | undefined,
  n: number,
  short = false,
): { text: string; range?: { start: number; end: number }; gone: boolean } {
  const name = short ? (file.split('/').at(-1) ?? file) : file;
  if (file === WHOLE_REVIEW) return { text: 'Whole change', gone: false };
  if (!history) return { text: name, gone: false };
  const removedIn = history.removedIn;
  if (removedIn !== undefined && removedIn <= n) {
    const before = Object.entries(history.at)
      .map(([round, range]) => ({ round: Number(round), range }))
      .filter((entry) => entry.round < removedIn)
      .toSorted((a, b) => b.round - a.round)[0]?.range;
    return {
      text: `was ${name}${before ? `:${span(before)}` : ''} · removed in Round ${removedIn}`,
      range: before,
      gone: true,
    };
  }
  const range = history.at[n] ?? { start: history.start, end: history.end };
  return { text: `${name}:${span(range)}`, range, gone: false };
}

type HunkRange = { oldStart: number; oldEnd: number; newStart: number; newEnd: number };

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

function hunkRanges(patch: string): HunkRange[] {
  return patch.split('\n').flatMap((text) => {
    const match = HUNK.exec(text);
    if (!match) return [];
    const [oldStart, oldCount, newStart, newCount] = match
      .slice(1)
      .map((number) => Number(number ?? 1)) as [number, number, number, number];
    const oldEnd = oldStart + oldCount - 1;
    return [{ oldStart, oldEnd, newStart, newEnd: newStart + newCount - 1 }];
  });
}

const isBetween = (n: number | undefined, start: number, end: number) =>
  n !== undefined && n >= start && n <= end;

export function focusChunks(chunks: DiffChunk[], patch: string, context = 3): DiffChunk[] {
  const ranges = hunkRanges(patch);
  if (ranges.length === 0) return chunks;
  const isOwn = ({ type, oldLineNumber, newLineNumber }: DiffLine) =>
    ranges.some(
      (range) =>
        (type === 'delete' && isBetween(oldLineNumber, range.oldStart, range.oldEnd)) ||
        (type === 'add' && isBetween(newLineNumber, range.newStart, range.newEnd)),
    );
  const focused = chunks.flatMap(({ lines }) => {
    const own = lines.flatMap((line, index) => (isOwn(line) ? [index] : []));
    const runs: DiffLine[][] = [];
    let last = -Infinity;
    for (const [index, line] of lines.entries()) {
      if (!own.some((at) => Math.abs(at - index) <= context)) continue;
      if (index === last + 1) runs.at(-1)?.push(line);
      else runs.push([line]);
      last = index;
    }
    return runs.map(chunkOf);
  });
  return focused.length > 0 ? focused : chunks;
}

export function changeAt(chunks: DiffChunk[], line: number): string | undefined {
  for (const chunk of chunks) {
    let oldLine = chunk.oldStart;
    let newLine = chunk.newStart;
    let removed = 0;
    let added = 0;
    const found = () => {
      const start = newLine - added;
      return removed + added > 0 && line >= start && line <= Math.max(start, newLine - 1);
    };
    const header = () => `@@ -${oldLine - removed},${removed} +${newLine - added},${added} @@`;
    for (const { type } of chunk.lines) {
      if (type === 'delete') {
        removed += 1;
        oldLine += 1;
      } else if (type === 'add') {
        added += 1;
        newLine += 1;
      } else {
        if (found()) return header();
        removed = 0;
        added = 0;
        oldLine += 1;
        newLine += 1;
      }
    }
    if (found()) return header();
  }
  return undefined;
}

export type ChangeSource = {
  part: RoundThread;
  round: number;
  item: string;
};

export function sourcesOf({
  change,
  file,
  n,
  contents,
  histories,
}: {
  change: string;
  file: string;
  n: number;
  contents: RoundContent[];
  histories: Record<string, ThreadHistory>;
}): ChangeSource[] {
  const own = hunkRanges(change);
  const touches = (threadId: string) => {
    const patch = histories[threadId]?.segments.find((s) => s.round === n)?.patch ?? '';
    return hunkRanges(patch).some((a) =>
      own.some(
        (b) =>
          (a.oldStart <= b.oldEnd && b.oldStart <= a.oldEnd) ||
          (a.newStart <= b.newEnd && b.newStart <= a.newEnd),
      ),
    );
  };
  const sources = new Map<string, ChangeSource>();
  for (const { round, threads, fromAgent } of [...contents].toReversed()) {
    for (const part of threads) {
      const { id, file: path } = part.thread;
      if (path !== file || sources.has(id) || !touches(id)) continue;
      if (part.sent.length > 0) sources.set(id, { part, round: round.n, item: id });
      else if (fromAgent.some((thread) => thread.id === id)) {
        sources.set(id, { part, round: round.n, item: 'agent' });
      }
    }
  }
  return [...sources.values()];
}

export type Addressed = ChangeSource & {
  start: number;
  end: number;
  segment: ThreadSegment;
};

export function addressedComments(
  { contents, drafts }: { contents: RoundContent[]; drafts: RoundThread[] },
  histories: Record<string, ThreadHistory>,
): Addressed[] {
  const seen = new Set(drafts.map(({ thread }) => thread.id));
  const result: Addressed[] = [];
  for (const { round, next, threads } of [...contents].toReversed()) {
    for (const part of threads) {
      const { id, side } = part.thread;
      if (seen.has(id) || part.sent.length === 0) continue;
      seen.add(id);
      const history = histories[id];
      const segment = history?.segments.find((s) => s.round === round.n);
      if (side === 'old' || !history || !segment || !(round.doneAt || next)) continue;
      const options = optionAnswer(part.thread);
      if (options && !options.answerId) continue;
      const { start, end } = history;
      result.push({ part, round: round.n, item: id, start, end, segment });
    }
  }
  return result;
}

function chunkOf(lines: DiffLine[]): DiffChunk {
  const oldStart = lines.find((l) => l.oldLineNumber !== undefined)?.oldLineNumber ?? 0;
  const newStart = lines.find((l) => l.newLineNumber !== undefined)?.newLineNumber ?? 0;
  return {
    header: `@@ -${oldStart} +${newStart} @@`,
    oldStart,
    oldLines: lines.filter((l) => l.type !== 'add').length,
    newStart,
    newLines: lines.filter((l) => l.type !== 'delete').length,
    lines,
  };
}

export type SideRow = { left?: DiffLine; right?: DiffLine };

export function sideBySide(lines: DiffLine[]): SideRow[] {
  const rows: SideRow[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line?.type === 'normal') {
      rows.push({ left: line, right: line });
      i++;
      continue;
    }
    const { deleted, added, end } = changeRunAt(lines, i);
    for (let k = 0; k < Math.max(deleted.length, added.length); k++) {
      rows.push({ left: deleted[k], right: added[k] });
    }
    i = end;
  }
  return rows;
}

export function contextChunk(
  text: string,
  range: { start: number; end: number },
  context = 3,
): DiffChunk {
  const all = splitFileLines(text);
  const from = Math.max(1, range.start - context);
  return codeChunk(all.slice(from - 1, range.end + context), from);
}

export function lensViewsFor(
  source: string | undefined,
  file: string,
  range: { start: number; end: number } | undefined,
): string[] {
  if (!source || !range) return [];
  const ids = source.split('\n').flatMap((text) => {
    const [, id, path, from, to] =
      /^\s*\/\/\s*lens\s+(\w+)\s*:\s*(\S+):(\d+)-(\d+)/.exec(text) ?? [];
    const isHere = path === file && Number(from) <= range.end && Number(to) >= range.start;
    return id && isHere ? [id] : [];
  });
  return [...new Set(ids)];
}

export function viewsNamed(body: string, known: ReadonlySet<string>): string[] {
  const ids = [...body.matchAll(/`(\w+)`/g)].flatMap((match) => match[1] ?? []);
  return [...new Set(ids)].filter((id) => known.has(id));
}

export type FollowUp = {
  round?: number;
  messages: { id: string; body: string; place?: string }[];
};

export function followUpOn(
  threadId: string,
  n: number,
  { contents, drafts }: { contents: RoundContent[]; drafts: RoundThread[] },
  isLinked: (commentId: string) => boolean,
): FollowUp | undefined {
  const messagesIn = (parts: RoundThread[]) =>
    parts
      .filter(({ thread }) => thread.id === threadId || isLinked(thread.id))
      .flatMap(({ thread, sent }) => {
        const line = lineSpan(thread.line)[1];
        const place =
          thread.id === threadId ? undefined : `${thread.file.split('/').at(-1)}:${line}`;
        return sent.map(({ id, body }) => ({ id, body, place }));
      });
  for (const later of contents.filter((content) => content.round.n > n)) {
    const messages = messagesIn([...later.general, ...later.threads]);
    if (messages.length > 0) return { round: later.round.n, messages };
  }
  const messages = messagesIn(drafts);
  return messages.length > 0 ? { messages } : undefined;
}

export function nextOpen(ids: string[], isSettled: (id: string) => boolean, from: string | null) {
  const start = from === null ? -1 : ids.indexOf(from);
  for (let step = 1; step <= ids.length; step += 1) {
    const id = ids[(start + step) % ids.length];
    if (id !== undefined && !isSettled(id)) return id;
  }
  return null;
}

export function wholeFileRows(text: string, chunks: DiffChunk[]): DiffLine[] {
  const all = splitFileLines(text);
  const added = new Set<number>();
  const removedBefore = new Map<number, DiffLine[]>();
  for (const chunk of chunks) {
    chunk.lines.forEach((line, index) => {
      if (line.type === 'add' && line.newLineNumber !== undefined) added.add(line.newLineNumber);
      if (line.type !== 'delete') return;
      const next = chunk.lines.slice(index + 1).find((l) => l.type !== 'delete');
      const previous = chunk.lines
        .slice(0, index)
        .toReversed()
        .find((l) => l.type !== 'delete' && l.newLineNumber !== undefined);
      const anchor = next?.newLineNumber ?? (previous?.newLineNumber ?? 0) + 1;
      removedBefore.set(anchor, [...(removedBefore.get(anchor) ?? []), line]);
    });
  }
  const rows: DiffLine[] = [];
  for (let n = 1; n <= all.length + 1; n += 1) {
    rows.push(...(removedBefore.get(n) ?? []));
    if (n > all.length) break;
    rows.push({
      type: added.has(n) ? 'add' : 'normal',
      content: all[n - 1] ?? '',
      newLineNumber: n,
    });
  }
  return rows;
}

export function draftSummary(drafts: RoundThread[]): string {
  const whole = drafts.filter(isGeneral).length;
  const lines = drafts.length - whole;
  const parts = [
    lines > 0 ? `${lines} line comment${lines === 1 ? '' : 's'}` : '',
    whole > 0 ? `${whole} on the whole change` : '',
  ].filter(Boolean);
  return parts.join(', ');
}

export function lineNow(then: string, now: string): (line: number) => number | undefined {
  const found = new Map<number, number>();
  let old = 1;
  let current = 1;
  for (const part of diffLines(then, now)) {
    const count = part.count ?? 0;
    if (!part.added && !part.removed) {
      for (let i = 0; i < count; i += 1) found.set(old + i, current + i);
    }
    if (!part.added) old += count;
    if (!part.removed) current += count;
  }
  return (line) => found.get(line);
}
