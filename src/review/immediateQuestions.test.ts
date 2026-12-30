import { describe, expect, it } from 'vitest';

import type { ImmediateQuestion } from '@/review/model';

import {
  buildComment,
  formatOpenQuestions,
  formatQuestion,
  isOpenQuestion,
  isUnanswered,
} from '@/review/immediateQuestions';

const question: ImmediateQuestion = {
  id: 'k1',
  file: 'src/cache.ts',
  start: 4,
  end: 9,
  enclosingName: 'read',
  messages: [
    { id: 'm1', from: 'reviewer', body: 'why a cache?', at: '' },
    { id: 'm2', from: 'agent', body: 'It saves a query.', at: '' },
    { id: 'm3', from: 'reviewer', body: 'drop it?', at: '', viewing: 'src/db.ts:1-3 query' },
  ],
};

describe('immediate questions', () => {
  it('gives the agent the whole conversation first, then only what is new', () => {
    expect(formatQuestion(question, true)).toBe(
      [
        'Immediate question k1 on src/cache.ts:L4-L9 (read)',
        'Reviewer: why a cache?',
        'You: It saves a query.',
        'Reviewer (looking at src/db.ts:1-3 query): drop it?',
      ].join('\n'),
    );
    expect(formatQuestion(question, false)).not.toContain('why a cache?');
    expect(formatQuestion(question, false)).toContain('drop it?');
  });

  it('is open until it becomes a comment, and again when that comment is removed', () => {
    expect(isOpenQuestion(question, new Set())).toBe(true);
    expect(isOpenQuestion({ ...question, commentId: 't' }, new Set(['t']))).toBe(false);
    expect(isOpenQuestion({ ...question, commentId: 't' }, new Set())).toBe(true);
  });

  it('waits only while the reviewer asked last', () => {
    expect(isUnanswered(question)).toBe(true);
    expect(isUnanswered({ ...question, messages: question.messages.slice(0, 2) })).toBe(false);
  });

  it('builds a comment from the answer, the question it answers and a last note', () => {
    expect(buildComment(question, 'm2', ' keep the name ')).toBe(
      'Build this: why a cache?\n\nIt saves a query.\n\nkeep the name',
    );
  });

  it('names the code to leave alone, and says nothing when there is none', () => {
    expect(formatOpenQuestions([question])).toContain('- src/cache.ts:L4-L9');
    expect(formatOpenQuestions([])).toBe('');
  });
});
