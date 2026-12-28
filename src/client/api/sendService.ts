import { api } from '@/client/api/api';
import type { SavedReview } from '@/client/api/reviewService';

export const sendService = {
  send: (review: string) => api.post<SavedReview>(`${review}/api/sends`),
};
