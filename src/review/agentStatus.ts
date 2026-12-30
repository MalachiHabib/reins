import type { CommitAsk } from '@/review/commitRequest';
import type { Comment, ImmediateQuestion, CodeSpot } from '@/review/model';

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
  held: (CodeSpot & { id: string })[];
  commit: CommitAsk | null;
};

export type TakenQuestions = { text: string; questions: ImmediateQuestion[] };

export function getAgentState(
  submissions: Pick<ReviewSubmissions, 'working' | 'agentListening'>,
): AgentState {
  if (submissions.working) {
    return 'working';
  }
  return submissions.agentListening ? 'listening' : 'away';
}
