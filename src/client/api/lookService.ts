import type { LookAround } from '@/git/lookAround';
import { api } from '@/client/api/api';

export type LookView = LookAround & { code: string };

export const lookService = {
  around: (review: string, file: string, line: number, name?: string) =>
    api.get<LookView>(`${review}/api/look-around`, { params: { file, line, name } }),
};
