import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createCommentCommand } from '@/cli/comment';
import { parseComments } from '@/review/commentInput';
import { findReview, openReview } from '@/review/openReviews';
import type { Review } from '@/review/review';
import { createDiffSelection } from '@/utils/diffSelection';

const env = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
);
const thread = (body: string) => ({
  type: 'thread',
  filePath: 'a.ts',
  position: { side: 'new', line: 1 },
  body,
});

describe('reins comment', () => {
  let dir: string;
  let review: Review;
  let printed: string[];
  let failed: string[];

  const runOn = (id: string, ...args: string[]) =>
    createCommentCommand().parseAsync(['node', 'reins', ...args, '--review', id]);
  const run = (...args: string[]) => runOn(review.id, ...args);
  const say = (body: string) => review.add(parseComments(thread(body))).ids[0] ?? '';

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'reins-comment-'));
    vi.stubEnv('REINS_CONFIG_DIR', join(dir, 'config'));
    const repoPath = join(dir, 'repo');
    execFileSync('git', ['init', '-q', repoPath], { env });
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repoPath, env });
    writeFileSync(join(repoPath, 'a.ts'), 'one\n');
    git('add', '.');
    git('-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-qm', 'one');
    writeFileSync(join(repoPath, 'a.ts'), 'two\n');
    const { id } = await openReview({ repoPath, selection: createDiffSelection('HEAD', '.') });
    review = findReview(id);

    printed = [];
    failed = [];
    vi.spyOn(process, 'cwd').mockReturnValue(repoPath);
    vi.spyOn(process, 'exit').mockImplementation((code) => {
      throw new Error(`exit ${code}`);
    });
    vi.spyOn(console, 'log').mockImplementation((text: string) => void printed.push(text));
    vi.spyOn(console, 'error').mockImplementation((text: string) => void failed.push(text));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    process.exitCode = undefined;
    rmSync(dir, { recursive: true, force: true });
  });

  it('adds comments, and shows the agent at work', async () => {
    await run('add', JSON.stringify(thread('Hi')));
    const [comment] = review.contents.comments;
    expect(comment?.messages[0]?.body).toBe('Hi');
    expect(printed).toEqual([
      JSON.stringify({ success: true, count: 1, ids: [comment?.id], warnings: [] }),
    ]);
    expect(review.agentStatus().isWorking).toBe(true);
  });

  it('says why it failed: bad JSON, a bad comment, or no such review', async () => {
    await expect(run('add', '{')).rejects.toThrow('exit 1');
    await expect(run('add', JSON.stringify(thread('')))).rejects.toThrow('exit 1');
    await expect(runOn('nope', 'add', '{}')).rejects.toThrow('exit 1');
    expect(failed).toEqual([
      'Error: Invalid comment JSON',
      'Error: Invalid comment import field: body',
      `Error: No open review "nope". Open reviews: ${review.id}.`,
    ]);
  });

  it('acknowledges comments by name', async () => {
    const id = say('Why?');
    await run('ack', 'a.ts:L1');
    expect(printed).toEqual([JSON.stringify({ success: true, acknowledged: [id] })]);
    expect(review.contents.comments[0]?.messages.at(-1)).toMatchObject({
      author: 'Agent',
      body: '✓',
    });
  });

  it('prints the comments as text or JSON', async () => {
    say('Why?');
    await run('get');
    await run('get', '--format', 'json');
    expect(printed[0]).toContain('a.ts:L1\nWhy?');
    expect(JSON.parse(printed[1] ?? '')).toMatchObject({
      comments: [{ messages: [{ body: 'Why?' }] }],
    });
  });

  it('removes every comment it can and reports the rest', async () => {
    const id = say('Why?');
    await expect(run('remove', 'nope', id)).rejects.toThrow('exit 1');
    expect(JSON.parse(printed[0] ?? '')).toEqual({
      success: false,
      resolved: [id],
      errors: [{ threadId: 'nope', error: 'No such comment' }],
    });
  });

  describe('wait', () => {
    const wait = (...args: string[]) => run('wait', '--interval', '1', ...args);
    const ask = () =>
      review.askQuestion({ file: 'a.ts', start: 1, end: 1, body: 'Who uses this?' });

    it('says the agent is listening, then prints the comments of the next send', async () => {
      say('Why?');
      const waiting = wait();
      expect(review.agentStatus()).toMatchObject({ isListening: true, isWorking: false });
      review.sendRound();
      await waiting;
      expect(printed[0]).toContain('Why?');
      expect(printed[1]).toBe('Send #1. Wait for the next one with --after 1.');
    });

    it('says which send it dealt with, unless another is already there', async () => {
      review.sendRound();
      review.sendRound();
      await wait('--after', '1');
      expect(review.contents.rounds[0]?.doneAt).toBeUndefined();

      const waiting = wait('--after', '2');
      expect(review.contents.rounds[1]?.doneAt).toBeDefined();
      review.sendRound();
      await waiting;
    });

    it('prints an immediate question without waiting for a send', async () => {
      const waiting = wait();
      ask();
      await waiting;
      expect(printed[0]).toContain('Who uses this?');
      expect(printed[0]).toContain('Answer with: reins question answer');
      expect(printed[1]).toBe('Nothing was sent. Wait again with --after 0.');
    });

    it('prints a send, its questions and its commit request as one JSON object', async () => {
      const waiting = wait('--json');
      const id = say('Why?');
      const question = ask();
      review.commit.askForMessage('');
      await waiting;
      expect(printed).toHaveLength(1);
      expect(JSON.parse(printed[0] ?? '')).toMatchObject({
        event: 'sent',
        after: 1,
        questions: [{ id: question.id }],
        threads: [{ id }],
        held: [{ id: question.id }],
        commit: { action: 'propose' },
      });
    });

    it('prints only the question as JSON when nothing was sent', async () => {
      const waiting = wait('--json');
      const { id } = ask();
      await waiting;
      expect(JSON.parse(printed[0] ?? '')).toMatchObject({
        event: 'question',
        after: 0,
        questions: [{ id }],
        threads: [],
        held: [],
        commit: null,
      });
    });

    it.for([
      [[], `Review ID is closed.`],
      [
        ['--json'],
        '{"event":"closed","after":0,"questions":[],"threads":[],"held":[],"commit":null}',
      ],
    ] as const)('exits with code 2 when the review closes %j', async ([args, said]) => {
      const waiting = wait(...args);
      review.close();
      await waiting;
      expect(printed).toEqual([said.replace('ID', review.id)]);
      expect(process.exitCode).toBe(2);
    });

    it('fails for a review that was never open, rather than calling it closed', async () => {
      await expect(runOn('nope', 'wait')).rejects.toThrow('exit 1');
      await expect(runOn('nope', 'wait', '--json')).rejects.toThrow('exit 1');
      expect(printed).toEqual([]);
      expect(failed[0]).toContain('Error: No open review "nope".');
      expect(JSON.parse(failed[1] ?? '')).toMatchObject({ success: false });
    });
  });
});
