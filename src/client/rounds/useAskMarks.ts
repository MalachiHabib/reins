import { useCallback } from 'react';

import type { AskMark } from '@/client/rounds/askReview';
import { useStoredForReview } from '@/client/shared/useStoredForReview';

const askKey = (round: number, threadId: string) => `${round}:${threadId}`;

export function useAskMarks(reviewKey: string) {
  const [marks, updateMarks] = useStoredForReview<Record<string, AskMark>>(
    'reins.askMarks',
    reviewKey,
    {},
  );
  const [asks, updateAsks] = useStoredForReview<Record<string, string>>(
    'reins.askComments',
    reviewKey,
    {},
  );
  const setMark = useCallback(
    (round: number, threadId: string, mark: AskMark | null) =>
      updateMarks((current) => {
        const { [askKey(round, threadId)]: _was, ...others } = current;
        return mark ? { ...others, [askKey(round, threadId)]: mark } : others;
      }),
    [updateMarks],
  );
  const linkComment = useCallback(
    (commentId: string, round: number, threadId: string) =>
      updateAsks((current) => ({ ...current, [commentId]: askKey(round, threadId) })),
    [updateAsks],
  );
  return {
    markOf: (round: number, threadId: string): AskMark | undefined =>
      marks[askKey(round, threadId)],
    setMark,
    linkComment,
    isLinked: (commentId: string, round: number, threadId: string) =>
      asks[commentId] === askKey(round, threadId),
  };
}
