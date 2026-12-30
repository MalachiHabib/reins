import type { DiffSide } from '@/types/diff';
import { REVIEWER_AUTHOR } from '@/utils/reviewProtocol';
import { api } from '@/client/api/api';
import type { VersionedReview } from '@/client/api/reviewService';

export type NewComment = {
  filePath: string;
  body: string;
  side: DiffSide;
  line: number | { start: number; end: number };
  codeSnapshot?: { content: string };
};

const author = REVIEWER_AUTHOR;
const commentPath = (review: string, id: string) =>
  `${review}/api/comments/${encodeURIComponent(id)}`;
const messagePath = (review: string, id: string, messageId: string) =>
  `${commentPath(review, id)}/messages/${encodeURIComponent(messageId)}`;

export const commentService = {
  add: (review: string, { side, line, ...comment }: NewComment) =>
    api.post<VersionedReview & { ids: string[] }>(`${review}/api/comments`, {
      type: 'thread',
      ...comment,
      position: { side, line },
      author,
    }),
  reply: (review: string, threadId: string, body: string) =>
    api.post<VersionedReview>(`${review}/api/comments`, { type: 'reply', threadId, body, author }),
  edit: (review: string, id: string, messageId: string, body: string) =>
    api.patch<VersionedReview>(messagePath(review, id, messageId), { body }),
  remove: (review: string, id: string) => api.delete<VersionedReview>(commentPath(review, id)),
  removeMessage: (review: string, id: string, messageId: string) =>
    api.delete<VersionedReview>(messagePath(review, id, messageId)),
};
