import { headCommit, readRepoState } from '@/git/repoState';

import {
  type CommitAsk,
  commitAsk,
  type CommitRequest,
  type CommitState,
  formatCommitRequest,
} from '@/review/commitRequest';
import { ReviewError } from '@/review/model';

export type CommitProgress = { request: CommitRequest | null; headAtApproval?: string };

type CommitFlowOptions = {
  repoPath: string;
  isWorkingTree: boolean;
  read: () => CommitProgress;
  write: (progress: CommitProgress) => void;
  update: (act: () => void) => void;
  wakeAgent: () => number;
};

export class CommitFlow {
  constructor(private readonly options: CommitFlowOptions) {}

  private get request(): CommitRequest | null {
    return this.options.read().request;
  }

  state(): CommitState {
    const { isWorkingTree, repoPath } = this.options;
    return { request: this.request, repo: isWorkingTree ? readRepoState(repoPath) : null };
  }

  isCommitting(): boolean {
    return this.request?.status === 'approved' || this.request?.status === 'committed';
  }

  textFor(send: number): string {
    return this.request?.send === send ? formatCommitRequest(this.request) : '';
  }

  askFor(send: number): CommitAsk | null {
    return this.request?.send === send ? commitAsk(this.request) : null;
  }

  askForMessage(notes: string): void {
    this.options.update(() => {
      const message = this.request?.status === 'proposed' ? this.request.message : '';
      this.askAgent({ status: 'requested', notes, message });
    });
  }

  propose(message: string): void {
    needsMessage(message);
    this.options.update(() => {
      if (this.request?.status !== 'requested') {
        throw new ReviewError('conflict', 'The reviewer has not asked for a commit');
      }
      this.set({ ...this.request, status: 'proposed', message });
    });
  }

  approve(message: string): void {
    needsMessage(message);
    this.options.update(() => {
      if (this.request?.status !== 'proposed') {
        throw new ReviewError('conflict', 'There is no proposal to approve');
      }
      this.askAgent({ status: 'approved', message }, headCommit(this.options.repoPath));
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

  settle(after: number): void {
    const { request, headAtApproval } = this.options.read();
    if (!request || after < request.send) {
      return;
    }
    if (request.status === 'requested') {
      this.set(null);
    }
    if (request.status === 'approved') {
      const isCommitted = headCommit(this.options.repoPath) !== headAtApproval;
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
    const send = this.options.wakeAgent();
    this.set({ notes: '', message: '', ...request, send }, headAtApproval);
  }

  private set(request: CommitRequest | null, headAtApproval?: string): void {
    if (request !== this.request) {
      this.options.write({ request, headAtApproval });
    }
  }
}

function needsMessage(message: string): void {
  if (!message) {
    throw new ReviewError('invalid', 'A commit message is required');
  }
}
