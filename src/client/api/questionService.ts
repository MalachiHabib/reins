import type { CodeSpot, ImmediateQuestion } from '@/review/model';
import { api } from '@/client/api/api';
import type { VersionedReview } from '@/client/api/reviewService';

export type NewQuestion = CodeSpot & { id?: string; viewing?: string; body: string };

export const questionService = {
  ask: (review: string, question: NewQuestion) =>
    api.post<VersionedReview & { question: ImmediateQuestion }>(
      `${review}/api/questions`,
      question,
    ),
  build: (review: string, id: string, answerId: string, note?: string) =>
    api.post<VersionedReview>(`${review}/api/questions/${id}/build`, { answerId, note }),
  drop: (review: string, id: string) =>
    api.delete<VersionedReview>(`${review}/api/questions/${id}`),
};
