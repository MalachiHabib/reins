import { api } from '@/client/api/api';
import type { VersionedReview } from '@/client/api/reviewService';

export const sendService = {
  send: (review: string) => api.post<VersionedReview>(`${review}/api/sends`),
};
