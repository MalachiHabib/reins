import type { CommitAsk } from '@/review/commitRequest';
import type { Comment, Look, LookSpot } from '@/review/model';

export type AgentState = 'working' | 'listening' | 'away';

export type ReviewSubmissions = {
  count: number;
  working: boolean;
  workingSince?: string | null;
  agentListening?: boolean;
  questions?: number;
};

export type Handoff = {
  threads: Comment[];
  held: (LookSpot & { id: string })[];
  commit: CommitAsk | null;
};

export type TakenQuestions = { text: string; questions: Look[] };

export function getAgentState(
  submissions: Pick<ReviewSubmissions, 'working' | 'agentListening'>,
): AgentState {
  if (submissions.working) return 'working';
  return submissions.agentListening ? 'listening' : 'away';
}
