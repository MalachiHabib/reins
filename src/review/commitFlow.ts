import type { Worktree } from '@/git/worktree';

import {
  type CommitTask,
  toCommitTask,
  type CommitRequest,
  type CommitState,
  formatCommitRequest,
} from '@/review/commitRequest';
import { ReviewError } from '@/review/model';

export type CommitProgress = { request: CommitRequest | null; headAtApproval?: string };

type CommitFlowOptions = {
  worktree: Worktree;
  isWorkingTree: boolean;
  read: () => CommitProgress;
  write: (progress: CommitProgress) => void;
  update: (makeChanges: () => void) => void;
  startNextSend: () => number;
};

export class CommitFlow {
  constructor(private readonly options: CommitFlowOptions) {}

  private get request(): CommitRequest | null {
    return this.options.read().request;
  }

  state(): CommitState {
    const { isWorkingTree, worktree } = this.options;
    return { request: this.request, repo: isWorkingTree ? worktree.state() : null };
  }

  isCommitting(): boolean {
    return this.request?.status === 'approved' || this.request?.status === 'committed';
  }

  textForSend(sendNumber: number): string {
    return this.request?.sendNumber === sendNumber ? formatCommitRequest(this.request) : '';
  }

  taskForSend(sendNumber: number): CommitTask | null {
    return this.request?.sendNumber === sendNumber ? toCommitTask(this.request) : null;
  }

  askForMessage(notes: string): void {
    this.options.update(() => {
      const message = this.request?.status === 'proposed' ? this.request.message : '';
      this.askAgent({ status: 'requested', notes, message });
    });
  }

  propose(message: string): void {
    requireMessage(message);
    this.options.update(() => {
      if (this.request?.status !== 'requested') {
        throw new ReviewError('conflict', 'The reviewer has not asked for a commit');
      }
      this.set({ ...this.request, status: 'proposed', message });
    });
  }

  approve(message: string): void {
    requireMessage(message);
    this.options.update(() => {
      if (this.request?.status !== 'proposed') {
        throw new ReviewError('conflict', 'There is no proposal to approve');
      }
      this.askAgent({ status: 'approved', message }, this.options.worktree.head());
    });
  }

  askForPush(): void {
    this.options.update(() => {
      const isBusy = this.request !== null && this.request.status !== 'committed';
      if (isBusy || !this.state().repo?.canPush) {
        throw new ReviewError('conflict', 'There is nothing to push');
      }
      this.askAgent({ status: 'pushing' });
    });
  }

  cancel(): void {
    this.set(null);
  }

  recordSendFinished(finishedSend: number): void {
    const { request, headAtApproval } = this.options.read();
    if (!request || finishedSend < request.sendNumber) {
      return;
    }
    if (request.status === 'requested') {
      this.set(null);
    }
    if (request.status === 'approved') {
      const isCommitted = this.options.worktree.head() !== headAtApproval;
      this.set({ ...request, status: isCommitted ? 'committed' : 'proposed' });
    }
    if (request.status === 'pushing') {
      this.set({ ...request, status: 'committed' });
    }
  }

  private askAgent(
    request: Pick<CommitRequest, 'status'> & Partial<Omit<CommitRequest, 'send'>>,
    headAtApproval?: string,
  ): void {
    const send = this.options.startNextSend();
    this.set({ notes: '', message: '', ...request, sendNumber: send }, headAtApproval);
  }

  private set(request: CommitRequest | null, headAtApproval?: string): void {
    if (request !== this.request) {
      this.options.write({ request, headAtApproval });
    }
  }
}

function requireMessage(message: string): void {
  if (!message) {
    throw new ReviewError('invalid', 'A commit message is required');
  }
}
