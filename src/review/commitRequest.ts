import type { RepoState } from '@/git/worktree';

type CommitRequestStatus = 'requested' | 'proposed' | 'approved' | 'committed' | 'pushing';

export type CommitRequest = {
  status: CommitRequestStatus;
  notes: string;
  message: string;
  sendNumber: number;
};

export type CommitState = {
  request: CommitRequest | null;
  repo: RepoState | null;
};

const TASK_ACTIONS = { requested: 'propose', approved: 'commit', pushing: 'push' } as const;

export type CommitTask = {
  action: (typeof TASK_ACTIONS)[keyof typeof TASK_ACTIONS];
  message: string;
  notes: string;
};

export function toCommitTask(request: CommitRequest | null): CommitTask | null {
  if (!request || request.status === 'proposed' || request.status === 'committed') {
    return null;
  }
  const { status, message, notes } = request;
  return { action: TASK_ACTIONS[status], message, notes };
}

const section = (title: string, lines: string[]) =>
  [title, '==================================================', ...lines].join('\n');

export function formatCommitRequest(request: CommitRequest | null): string {
  if (!request || request.status === 'proposed' || request.status === 'committed') {
    return '';
  }

  if (request.status === 'pushing') {
    return section('Push', [
      'The reviewer said to push. Push the branch the way your rules say to, then wait again.',
    ]);
  }

  if (request.status === 'approved') {
    return section('Commit', [
      "The reviewer approved this commit message. Commit with it, then wait again. Don't push: the",
      'reviewer is asked about that next.',
      '',
      request.message,
    ]);
  }

  const lines = [
    'The reviewer asked you to commit. Propose a commit message with',
    '`reins commit propose --review <id> --message <message>`, then wait for approval.',
  ];
  if (request.message) {
    lines.push('', 'Your last proposal:', request.message);
  }
  if (request.notes) {
    lines.push('', 'The reviewer says:', request.notes);
  }
  return section('Commit', lines);
}
