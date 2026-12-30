import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Worktree } from '@/git/worktree';
import { parseComments } from '@/review/commentInput';
import { Review } from '@/review/review';
import { type OpenReview, ReviewStore } from '@/review/reviewStore';
import { IDLE } from '@/review/agentPresence';
import { getAgentState } from '@/review/agentStatus';

describe('Review', () => {
  let repoPath: string;
  let review: Review;
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  );
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: repoPath, env, stdio: 'pipe' });
  const open = (selectionKey = 'key') => {
    const store = ReviewStore.forWorktree(new Worktree(repoPath));
    const opened: OpenReview = {
      id: 'a1b2',
      selectionKey,
      repoPath,
      branch: 'main',
      hue: 0,
      startedAt: '',
      version: 0,
      options: { selection: { baseCommitish: 'HEAD', targetCommitish: '.' } },
      commit: { request: null },
      agent: IDLE,
      takenMessages: [],
    };
    store.writeOpen(opened);
    return new Review(store, opened);
  };
  const again = () => new Review(ReviewStore.forWorktree(new Worktree(repoPath)), review.open);

  const say = (author: string, body: string, more: object = {}) =>
    review.add(
      parseComments({
        type: 'thread',
        filePath: 'a.ts',
        position: { side: 'new', line: 1 },
        author,
        body,
        ...more,
      }),
    ).ids[0] ?? '';
  const rounds = () =>
    review.contents.comments.map(({ messages }) => messages.map(({ round }) => round));

  beforeEach(() => {
    repoPath = mkdtempSync(join(tmpdir(), 'reins-review-'));
    git('init', '-q');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'Test');
    git('config', 'commit.gpgsign', 'false');
    writeFileSync(join(repoPath, 'a.ts'), 'one\n');
    git('add', '-A');
    git('commit', '-qm', 'one');
    review = open();
  });
  afterEach(() => {
    rmSync(repoPath, { recursive: true, force: true });
  });

  it('hides files in this review only, and still does after a relaunch', () => {
    review.hide(['*.lock']);
    review.hide(['*.lock', 'gen/**']);
    expect(open().contents.hiddenGlobs).toEqual(['*.lock', 'gen/**']);
    expect(open('another review').contents.hiddenGlobs).toEqual([]);
  });

  it('puts what was written in the round it is sent in, and answers in the round they answer', () => {
    const threadId = say('User', 'Why?');
    expect(rounds()).toEqual([[undefined]]);

    review.sendRound();
    say('Agent', 'Because.', { type: 'reply', threadId });
    say('User', 'OK', { type: 'reply', threadId });
    expect(rounds()).toEqual([[1, 1, undefined]]);

    review.sendRound();
    expect(rounds()).toEqual([[1, 1, 2]]);
    expect(review.contents.rounds.map(({ number: n, sendNumber: send }) => [n, send])).toEqual([
      [1, 1],
      [2, 2],
    ]);
  });

  it('keeps a copy of the code for each round and new comment', () => {
    say('User', 'Why?');
    review.sendRound();
    const { comments, rounds: sent } = review.contents;
    expect(comments[0]?.snapshot).toMatch(/^[0-9a-f]{40}$/);
    expect(sent[0]?.snapshot).toMatch(/^[0-9a-f]{40}$/);
  });

  it('keeps a comment on a file outside the review, and says so', async () => {
    const comments = parseComments([
      { type: 'thread', filePath: 'no.ts', position: { side: 'new', line: 9 }, body: 'Hm' },
      { type: 'reply', threadId: 'gone', body: 'Yes' },
    ]);
    const { ids, warnings } = await review.addAndCheck(comments);
    expect(ids).toHaveLength(1);
    expect(warnings).toEqual([
      'no.ts:L9 is not in a file of this review. The comment is saved, but shows on no line.',
      'Skipped a reply to gone because there is no comment there.',
    ]);
  });

  it('is done with a round once the agent waits for the send after it', () => {
    review.sendRound();
    review.recordAgentWaiting();
    expect(review.contents.rounds[0]?.doneAt).toBeUndefined();
    review.recordAgentWaiting(1);
    expect(review.contents.rounds[0]?.doneAt).toBeDefined();
  });

  it('acknowledges comments by id or place, or none if one is missing', () => {
    const id = say('User', 'Why?');
    expect(() => review.acknowledge(['a.ts:L1', 'nope'])).toThrow('No thread found for: nope');
    expect(review.acknowledge(['a.ts:L1'])).toEqual([id]);
    expect(review.contents.comments[0]?.messages.at(-1)).toMatchObject({
      author: 'Agent',
      body: '✓',
    });
  });

  it('comes back after a relaunch with its send count', () => {
    say('User', 'Why?');
    review.sendRound();
    review.commit.askForMessage('');
    const before = review.contents;

    review = open();
    expect(review.contents).toEqual(before);
    expect(review.agentStatus().sendCount).toBe(2);
  });

  it('counts each change, so a page knows to load again', () => {
    const before = review.version;
    const id = say('User', 'Why?');
    review.edit(id, id, 'How?');
    review.remove(id);
    expect(review.version).toBe(before + 3);
    expect(() => review.remove(id)).toThrow('No such comment');
  });

  it('moves to another diff with its comments only after an approved commit', () => {
    say('User', 'Why?');
    review.moveTo('other');
    expect(review.contents.comments).toEqual([]);
    review.moveTo('key');

    review.commit.askForMessage('');
    review.commit.propose('feat: x');
    review.commit.approve('feat: x');
    review.moveTo('after');
    expect(review.contents.comments).toHaveLength(1);
  });

  it('sees at once what another command changed, and loses neither change', () => {
    const other = again();
    const first = say('User', 'Mine');
    other.hide(['*.lock']);
    other.remove(first);
    say('User', 'Mine too');
    expect(other.contents).toEqual(review.contents);
    expect(review.contents).toMatchObject({
      hiddenGlobs: ['*.lock'],
      comments: [{ messages: [{ body: 'Mine too' }] }],
    });
  });

  it('takes no changes once closed, but still tells what was said', () => {
    say('User', 'Why?');
    again().close();
    expect(review.isOpen).toBe(false);
    expect(() => review.hide(['*.lock'])).toThrow('Review a1b2 is closed');
    expect(review.commentsText()).toContain('Why?');
  });

  describe('the agent', () => {
    beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }));
    afterEach(() => void vi.useRealTimers());
    const agent = () => getAgentState(again().agentStatus());

    it('works on a send from listening until it waits again', () => {
      review.recordAgentListening();
      expect(agent()).toBe('listening');
      review.sendRound();
      expect(agent()).toBe('working');
      review.recordAgentWaiting(1);
      expect(agent()).toBe('listening');
    });

    it('is away once it stops listening, and a send then finds nobody', () => {
      review.recordAgentListening();
      vi.setSystemTime(Date.now() + 5000);
      expect(agent()).toBe('away');
      review.sendRound();
      expect(agent()).toBe('away');
    });

    it('is at work on any other command, unless it is waiting on the reviewer', () => {
      review.recordAgentListening();
      review.recordAgentWorking();
      expect(agent()).toBe('listening');
      vi.setSystemTime(Date.now() + 5000);
      review.recordAgentWorking();
      expect(agent()).toBe('working');
    });

    it('is working for the page without telling it to load again', () => {
      const { version } = review;
      review.recordAgentWorking();
      expect(review.version).toBe(version);
    });
  });

  describe('immediate questions', () => {
    const spot = { file: 'a.ts', start: 1, end: 2 };
    const ask = (more: object = {}) => review.askQuestion({ ...spot, body: 'why two?', ...more });

    it('go to the agent once each, without a round', () => {
      const { id } = ask();
      expect(review.agentStatus().untakenQuestionCount).toBe(1);
      expect(review.takeQuestions().text).toContain('why two?');
      expect(review.takeQuestions().text).toBe('');
      expect(review.contents.rounds).toEqual([]);

      review.answerQuestion(id, 'Because.');
      ask({ id, body: 'and three?' });
      const next = review.takeQuestions().text;
      expect(next).toContain('and three?');
      expect(next).not.toContain('why two?');
    });

    it('reach the agent as data too, and hold their code in what a send hands over', () => {
      const { id } = ask();
      expect(review.takeQuestions().questions).toMatchObject([
        { ...spot, id, messages: [{ from: 'reviewer', body: 'why two?' }] },
      ]);
      expect(review.handoff()).toEqual({ threads: [], held: [{ ...spot, id }], commit: null });
    });

    it('hold their code back from a round until dropped', () => {
      const { id } = ask();
      review.sendRound();
      expect(review.textForAgent()).toContain('- a.ts:L1-L2');
      review.dropQuestion(id);
      expect(review.textForAgent()).toBe('');
    });

    it('turn into a comment, come back if it is removed, and are gone once it is sent', () => {
      const { id } = ask();
      review.answerQuestion(id, 'Use a queue.');
      const answerId = review.contents.questions[0]?.messages[1]?.id ?? '';
      review.buildQuestion(id, answerId, 'Keep it small.');
      const [comment] = review.contents.comments;
      expect(comment?.messages[0]?.body).toBe(
        'Build this: why two?\n\nUse a queue.\n\nKeep it small.',
      );
      expect(review.textForAgent()).not.toContain('Still being designed');

      review.remove(comment?.id ?? '');
      expect(review.textForAgent()).toContain('Still being designed');

      review.buildQuestion(id, answerId, '');
      review.sendRound();
      expect(review.contents.questions).toEqual([]);
    });

    it('go out again after a relaunch', () => {
      ask();
      review.takeQuestions();
      review = open();
      expect(review.takeQuestions().text).toContain('why two?');
    });

    it('need text and a place', () => {
      expect(() => ask({ body: '' })).toThrow('needs text');
      expect(() => ask({ file: '' })).toThrow('a place');
      expect(() => review.answerQuestion('nope', 'x')).toThrow('No immediate question nope');
    });
  });
});
