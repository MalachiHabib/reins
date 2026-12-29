import type { DiffResponse } from '@/types/diff';
import { api } from '@/client/api/api';

export const diffService = {
  get: (review: string, ignoreWhitespace: boolean, signal?: AbortSignal) =>
    api.get<DiffResponse>(`${review}/api/diff`, { params: { ignoreWhitespace }, signal }),
};
