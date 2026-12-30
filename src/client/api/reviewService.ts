import type { ReviewContents } from '@/review/model';
import { api } from '@/client/api/api';

export type VersionedReview = ReviewContents & { version: number };

export const reviewService = {
  get: (review: string) => api.get<VersionedReview>(`${review}/api/review`),
  setHidden: (review: string, globs: string[]) =>
    api.put<VersionedReview>(`${review}/api/hidden`, { globs }),
};
