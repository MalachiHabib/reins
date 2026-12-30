import type { ReviewSubmissions } from '@/review/agentStatus';

const LISTENING_GRACE_MS = 5000;
const WORKING_GRACE_MS = 3 * 60_000;

export class AgentPresence {
  sends = 0;

  private isIdle = true;
  private lastActivityAt = 0;
  private workingSince: string | null = null;
  private lastPollAt = 0;

  wake(): void {
    this.sends += 1;
    if (this.isListening()) {
      this.markWorking();
    }
  }

  markWorking(): void {
    if (!this.isWorking()) {
      this.workingSince = new Date().toISOString();
    }
    this.isIdle = false;
    this.lastActivityAt = Date.now();
  }

  markIdle(): void {
    this.isIdle = true;
    this.workingSince = null;
  }

  notePoll(): void {
    this.lastPollAt = Date.now();
  }

  noteCall(): void {
    if (!this.isListening()) {
      this.markWorking();
    }
  }

  state(questions: number): ReviewSubmissions {
    const working = this.isWorking();
    return {
      count: this.sends,
      working,
      workingSince: working ? this.workingSince : null,
      agentListening: this.isListening(),
      questions,
    };
  }

  private isWorking(): boolean {
    return !this.isIdle && Date.now() - this.lastActivityAt < WORKING_GRACE_MS;
  }

  private isListening(): boolean {
    return Date.now() - this.lastPollAt < LISTENING_GRACE_MS;
  }
}
