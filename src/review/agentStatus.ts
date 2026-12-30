import type { CommitTask } from '@/review/commitRequest';
import type { Comment, ImmediateQuestion, CodeSpot } from '@/review/model';

export type AgentState = 'working' | 'listening' | 'away';

export type AgentStatus = {
  sendCount: number;
  isWorking: boolean;
  workingSince?: string | null;
  isListening?: boolean;
  untakenQuestionCount?: number;
};

export type Handoff = {
  threads: Comment[];
  held: (CodeSpot & { id: string })[];
  commit: CommitTask | null;
};

export type TakenQuestions = { text: string; questions: ImmediateQuestion[] };

export function getAgentState(status: Pick<AgentStatus, 'isWorking' | 'isListening'>): AgentState {
  if (status.isWorking) {
    return 'working';
  }
  return status.isListening ? 'listening' : 'away';
}
