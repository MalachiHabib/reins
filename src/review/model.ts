export type CommentPlace = { file: string; side: 'old' | 'new'; start: number; end: number };

export type Message = {
  id: string;
  author?: string;
  body: string;
  at: string;
  round?: number;
  isEdited?: boolean;
};

export type Comment = {
  id: string;
  on: CommentPlace | 'review';
  code?: string;
  snapshot?: string;
  messages: Message[];
};

export type Round = {
  number: number;
  sendNumber: number;
  sentAt: string;
  doneAt?: string;
  snapshot?: string;
  diagrams?: { path: string; source: string }[];
};

export type CodeSpot = { file: string; start: number; end: number };

export type QuestionMessage = {
  id: string;
  from: 'reviewer' | 'agent';
  body: string;
  at: string;
  viewing?: string;
};

export type ImmediateQuestion = CodeSpot & {
  id: string;
  enclosingName?: string;
  messages: QuestionMessage[];
  commentId?: string;
};

export type ReviewContents = {
  comments: Comment[];
  rounds: Round[];
  questions: ImmediateQuestion[];
  hiddenGlobs: string[];
};

export class ReviewError extends Error {
  constructor(
    readonly reason: 'invalid' | 'missing' | 'conflict',
    message: string,
  ) {
    super(message);
  }
}
