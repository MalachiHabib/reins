import { createId } from '@/utils/createId';
import { REVIEWER_AUTHOR } from '@/utils/reviewProtocol';

import { AgentPresence } from '@/review/agentPresence';
import type { Handoff, ReviewSubmissions, TakenQuestions } from '@/review/agentStatus';
import type { NewComment } from '@/review/commentInput';
import { addComments, editMessage, isNamed, removeComment } from '@/review/comments';
import { formatCommentsOutput } from '@/review/commentText';
import { CommitFlow } from '@/review/commitFlow';
import {
  buildComment,
  formatOpenQuestions,
  formatQuestion,
  isOpenQuestion,
  isWaiting,
} from '@/review/immediateQuestions';
import {
  type ImmediateQuestion,
  type CodeSpot,
  type ReviewContents,
  ReviewError,
  type Round,
} from '@/review/model';
import { findPlaceWarnings, type ReviewedFiles } from '@/review/placeWarnings';
import type { ReviewStore } from '@/review/reviewStore';

type ReviewParts = {
  store: ReviewStore;
  key: string;
  repoPath: string;
  isWorkingTree: boolean;
  readDiagrams: () => Round['diagrams'];
  files: ReviewedFiles;
};

type NewQuestion = CodeSpot & { id?: string; body: string; viewing?: string; name?: string };

export class Review {
  readonly agent = new AgentPresence();
  readonly commit: CommitFlow;
  version = 0;
  private saved: ReviewContents = { comments: [], rounds: [], questions: [], hidden: [] };
  private key: string;
  private readonly takenQuestions = new Set<string>();

  constructor(private readonly parts: ReviewParts) {
    this.key = parts.key;
    this.load();
    this.commit = new CommitFlow({
      repoPath: parts.repoPath,
      isWorkingTree: parts.isWorkingTree,
      wakeAgent: () => {
        this.agent.wake();
        this.save();
        return this.agent.sends;
      },
      onChange: () => this.touch(),
    });
  }

  get contents(): ReviewContents {
    return this.saved;
  }

  add(added: NewComment[]): { ids: string[]; warnings: string[] } {
    const { comments, ids, warnings } = addComments(this.saved.comments, added, this.round);
    if (comments !== this.saved.comments) {
      const isNew = ({ id }: { id: string }) =>
        !this.saved.comments.some((comment) => comment.id === id);
      const snapshot = comments.some(isNew)
        ? this.parts.store.snapshot(this.key, `t-${Date.now()}`)
        : undefined;
      this.change({
        comments: comments.map((comment) => (isNew(comment) ? { ...comment, snapshot } : comment)),
      });
    }
    return { ids, warnings };
  }

  async addAndCheck(added: NewComment[]): Promise<{ ids: string[]; warnings: string[] }> {
    const { ids, warnings } = this.add(added);
    const misplaced = await findPlaceWarnings(added, this.parts.files).catch(() => []);
    return { ids, warnings: [...misplaced, ...warnings] };
  }

  edit(id: string, messageId: string, body: string): void {
    if (!body) {
      throw new ReviewError('invalid', 'A message needs text');
    }
    this.changeComments(editMessage(this.saved.comments, id, messageId, body));
  }

  remove(id: string, messageId?: string): void {
    this.changeComments(removeComment(this.saved.comments, id, messageId));
  }

  acknowledge(names: string[], author = 'Agent'): string[] {
    const found = names.map((name) => this.saved.comments.find((item) => isNamed(item, name)));
    const missing = names.filter((_, index) => !found[index]);
    if (missing.length > 0) {
      throw new ReviewError('missing', `No thread found for: ${missing.join(', ')}`);
    }
    return this.add(
      found.map((comment) => ({ isReply: true, threadId: comment?.id, author, body: '✓' })),
    ).ids;
  }

  text(): string {
    return [
      this.commentsText(),
      formatOpenQuestions(this.openQuestions()),
      this.commit.textFor(this.agent.sends),
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  handoff(): Handoff {
    return {
      threads: this.saved.comments,
      held: this.openQuestions().map(({ id, file, start, end }) => ({ id, file, start, end })),
      commit: this.commit.askFor(this.agent.sends),
    };
  }

  commentsText(): string {
    const { comments } = this.saved;
    return comments.length > 0 ? formatCommentsOutput(comments) : '';
  }

  send(): void {
    this.commit.cancel();
    this.agent.wake();
    const n = this.round + 1;
    const round: Round = {
      n,
      send: this.agent.sends,
      sentAt: new Date().toISOString(),
      snapshot: this.parts.store.snapshot(this.key, n),
      diagrams: this.parts.readDiagrams(),
    };
    this.change({
      comments: this.saved.comments.map((comment) => ({
        ...comment,
        messages: comment.messages.map(({ isEdited: _, ...message }) => ({
          ...message,
          round: message.round ?? n,
        })),
      })),
      rounds: [...this.saved.rounds, round],
      questions: this.openQuestions(),
    });
  }

  agentIsWaiting(send?: number): void {
    this.agent.markIdle();
    if (send === undefined) {
      return;
    }
    const { rounds } = this.saved;
    if (rounds.some((round) => round.send === send && !round.doneAt)) {
      const doneAt = new Date().toISOString();
      this.change({
        rounds: rounds.map((round) => (round.send === send ? { ...round, doneAt } : round)),
      });
    }
    this.commit.settle(send);
  }

  submissions(): ReviewSubmissions {
    return this.agent.state(this.untakenQuestions().length);
  }

  ask({ id, body, viewing, file, start, end, name }: NewQuestion): ImmediateQuestion {
    const known = this.saved.questions.find((question) => question.id === id);
    const isSpot = file && Number.isInteger(start) && Number.isInteger(end);
    if (!body || (!known && !isSpot)) {
      throw new ReviewError('invalid', 'A question needs text and a place in the code');
    }
    const message = {
      id: createId(),
      from: 'reviewer' as const,
      body,
      at: new Date().toISOString(),
      ...(viewing && { viewing }),
    };
    const question: ImmediateQuestion = known
      ? { ...known, commentId: undefined, messages: [...known.messages, message] }
      : { id: createId().slice(0, 8), file, start, end, name, messages: [message] };
    this.change({
      questions: [...this.saved.questions.filter((other) => other !== known), question],
    });
    return question;
  }

  takeQuestions(): TakenQuestions {
    const questions = this.untakenQuestions();
    const text = questions
      .map((question) => {
        const isFirst = !question.messages.some((message) => this.takenQuestions.has(message.id));
        return formatQuestion(question, isFirst);
      })
      .join('\n\n');
    for (const question of questions) {
      for (const message of question.messages) {
        this.takenQuestions.add(message.id);
      }
    }
    if (text) {
      this.agent.markWorking();
    }
    return { text, questions };
  }

  answer(id: string, body: string): void {
    const question = this.question(id);
    if (!body) {
      throw new ReviewError('invalid', 'An answer needs text');
    }
    const message = {
      id: createId(),
      from: 'agent' as const,
      body,
      at: new Date().toISOString(),
    };
    this.changeQuestion(question, { messages: [...question.messages, message] });
  }

  build(id: string, answerId: string, note: string): void {
    const question = this.question(id);
    const { file, start, end } = question;
    const body = buildComment(question, answerId, note);
    const on = { file, side: 'new' as const, start, end };
    const { ids } = this.add([{ isReply: false, on, body, author: REVIEWER_AUTHOR }]);
    this.changeQuestion(question, { commentId: ids[0] });
  }

  drop(id: string): void {
    this.change({ questions: this.saved.questions.filter((question) => question.id !== id) });
  }

  moveTo(key: string): void {
    if (key === this.key) {
      return;
    }
    this.key = key;
    if (this.commit.isCommitting()) {
      this.save();
    } else {
      this.load();
    }
    this.touch();
  }

  hide(globs: string[]): void {
    if (globs.length === 0) {
      throw new ReviewError('invalid', 'Expected at least one glob');
    }
    this.setHidden([...this.saved.hidden, ...globs]);
  }

  setHidden(globs: string[]): void {
    this.change({ hidden: [...new Set(globs)] });
  }

  touch(): void {
    this.version += 1;
  }

  private get round(): number {
    return this.saved.rounds.at(-1)?.n ?? 0;
  }

  private load(): void {
    const { sends, ...contents } = this.parts.store.read(this.key);
    this.saved = contents;
    this.agent.sends = Math.max(sends, this.agent.sends);
  }

  private save(): void {
    this.parts.store.write(this.key, { ...this.saved, sends: this.agent.sends });
  }

  private change(changed: Partial<ReviewContents>): void {
    this.saved = { ...this.saved, ...changed };
    this.save();
    this.touch();
  }

  private changeComments(comments: ReviewContents['comments'] | null): void {
    if (!comments) {
      throw new ReviewError('missing', 'No such comment');
    }
    this.change({ comments });
  }

  private question(id: string): ImmediateQuestion {
    const question = this.saved.questions.find((other) => other.id === id);
    if (!question) {
      throw new ReviewError('missing', `No immediate question ${id}`);
    }
    return question;
  }

  private changeQuestion(question: ImmediateQuestion, changed: Partial<ImmediateQuestion>): void {
    this.change({
      questions: this.saved.questions.map((other) =>
        other.id === question.id ? { ...question, ...changed } : other,
      ),
    });
  }

  private openQuestions(): ImmediateQuestion[] {
    const ids = new Set(this.saved.comments.map(({ id }) => id));
    return this.saved.questions.filter((question) => isOpenQuestion(question, ids));
  }

  private untakenQuestions(): ImmediateQuestion[] {
    return this.openQuestions().filter(
      (question) =>
        isWaiting(question) && !this.takenQuestions.has(question.messages.at(-1)?.id ?? ''),
    );
  }
}
