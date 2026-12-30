import type { AgentState, AgentStatus } from '@/review/agentStatus';

import type { CodeView, DiffSelection, ReviewWidget } from '@/types/diff';
import type { DiffMode } from '@/types/watch';

export type ReviewOptions = {
  selection: DiffSelection;
  repoPath?: string;
  diffMode?: DiffMode;
  clearComments?: boolean;
  comments?: unknown[];
  contextLines?: number;
  view?: CodeView;
  title?: string;
  description?: string;
  widgets?: ReviewWidget[];
  widgetFiles?: string[];
  endsWithPage?: boolean;
};

export type ReviewSummary = {
  id: string;
  startedAt: string;
  repoName?: string;
  branch?: string;
  title?: string;
  description?: string;
  hue: number;
  commentCount: number;
  agent: AgentState;
  workingSince?: string;
};

export type OpenReviewResult = { id: string; isEmpty: boolean; warnings: string[] };

export type ReviewState = {
  codeVersion: number;
  reviewVersion: number;
  agent: AgentStatus;
};

export type PageState = {
  reviews: ReviewSummary[];
  appearance?: unknown;
  review?: ReviewState;
};
