import type { CommentTrigger } from '@/client/comments/useLineCommenting';
import type { CursorPosition } from '@/client/keyboard/types';
import type { AppearanceSettings } from '@/client/settings/appearanceSettings';
import type { CommentThread } from '@/client/types';
import type { DiffChunk, DiffSide, LineNumber } from '@/types/diff';

export type ThreadProps = {
  showAuthorBadges?: boolean;
  syntaxTheme?: AppearanceSettings['syntaxTheme'];
  onRemoveThread: (threadId: string) => void;
  onReplyToThread: (threadId: string, body: string) => Promise<void>;
  onRemoveMessage: (threadId: string, messageId: string) => void;
  onUpdateMessage: (threadId: string, messageId: string, newBody: string) => Promise<void>;
};

export type CursorProps = {
  cursor?: CursorPosition | null;
  fileIndex?: number;
  onLineClick?: (
    fileIndex: number,
    chunkIndex: number,
    lineIndex: number,
    side: 'left' | 'right',
  ) => void;
  commentTrigger?: CommentTrigger | null;
  onCommentTriggerHandled?: () => void;
};

export type AddLineComment = (
  line: LineNumber,
  body: string,
  codeContent?: string,
  side?: DiffSide,
) => Promise<void>;

export type ChunkProps = ThreadProps &
  CursorProps & {
    chunk: DiffChunk;
    chunkIndex: number;
    threads: CommentThread[];
    onAddComment: AddLineComment;
    filename?: string;
  };
