import { isWorkingTreeTarget, ReviewedDiff } from '@/git/reviewedDiff';
import { createId } from '@/utils/createId';
import { REVIEWER_AUTHOR } from '@/utils/reviewProtocol';

import { atWork, IDLE, isListening, isWorking } from '@/review/agentPresence';
import type { Handoff, AgentStatus, TakenQuestions } from '@/review/agentStatus';
import type { NewComment } from '@/review/commentInput';
import { addComments, editMessage, isNamed, removeComment } from '@/review/comments';
import { formatCommentsOutput } from '@/review/commentText';
import { CommitFlow } from '@/review/commitFlow';
import {
  buildComment,
  formatOpenQuestions,
  formatQuestion,
  isOpenQuestion,
  isUnanswered,
} from '@/review/immediateQuestions';
import {
  type ImmediateQuestion,
  type CodeSpot,
  type ReviewContents,
  ReviewError,
} from '@/review/model';
import { findPlaceWarnings } from '@/review/placeWarnings';
import type { OpenReview, ReviewStore, SavedReview } from '@/review/reviewStore';
import { loadWidgetFiles, WidgetFiles } from '@/review/widgetFiles';

type NewQuestion = CodeSpot & {
  id?: string;
  body: string;
  viewing?: string;
  enclosingName?: string;
};

type ReviewFiles = { open: OpenReview; saved: SavedReview };

export class Review {
  readonly commit: CommitFlow;
  readonly widgets: WidgetFiles;
  private unsaved: ReviewFiles | undefined;
  private lastReadOpen: OpenReview;

  constructor(
    private readonly store: ReviewStore,
    opened: OpenReview,
    private readonly diff = new ReviewedDiff(opened.options, store.worktree),
  ) {
    this.lastReadOpen = opened;
    const { selection } = opened.options;
    this.widgets = new WidgetFiles(() => this.open.options);
    this.commit = new CommitFlow({
      worktree: store.worktree,
      isWorkingTree: isWorkingTreeTarget(selection.targetCommitish),
      read: () => this.open.commit,
      write: (commit) => this.changeOpen({ commit }),
      update: (act) => this.update(act),
      startNextSend: () => this.startNextSend(),
    });
  }

  get id(): string {
    return this.lastReadOpen.id;
  }

  get open(): OpenReview {
    if (this.unsaved) {
      return this.unsaved.open;
    }
    this.lastReadOpen = this.store.readOpen(this.id) ?? this.lastReadOpen;
    return this.lastReadOpen;
  }

  get isOpen(): boolean {
    return this.store.readOpen(this.id) !== undefined;
  }

  get contents(): ReviewContents {
    const { sendCount: _, ...contents } = this.saved;
    return contents;
  }

  get version(): number {
    return this.open.version;
  }

  add(added: NewComment[]): { ids: string[]; warnings: string[] } {
    const snapshot = added.some(({ isReply }) => !isReply) ? this.store.snapshotNow() : undefined;
    return this.update(() => {
      const { comments, ids, warnings } = addComments(
        this.saved.comments,
        added,
        this.lastRoundNumber,
      );
      if (comments !== this.saved.comments) {
        const existingIds = new Set(this.saved.comments.map(({ id }) => id));
        this.store.keepSnapshot(this.open.selectionKey, `t-${Date.now()}`, snapshot);
        this.change({
          comments: comments.map((comment) =>
            existingIds.has(comment.id) ? comment : { ...comment, snapshot },
          ),
        });
      }
      return { ids, warnings };
    });
  }

  async addAndCheck(added: NewComment[]): Promise<{ ids: string[]; warnings: string[] }> {
    const { ids, warnings } = this.add(added);
    const misplaced = await findPlaceWarnings(added, {
      isAttached: (path) => this.widgets.isAttached(path),
      find: (path) => this.diff.findFile(path),
      countLines: (file, side) => this.diff.countLines(file, side),
    }).catch(() => []);
    return { ids, warnings: [...misplaced, ...warnings] };
  }

  edit(id: string, messageId: string, body: string): void {
    if (!body) {
      throw new ReviewError('invalid', 'A message needs text');
    }
    this.changeComments((comments) => editMessage(comments, id, messageId, body));
  }

  remove(id: string, messageId?: string): void {
    this.changeComments((comments) => removeComment(comments, id, messageId));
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

  textForAgent(): string {
    return [
      this.commentsText(),
      formatOpenQuestions(this.openQuestions()),
      this.commit.textForSend(this.saved.sendCount),
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  handoff(): Handoff {
    return {
      threads: this.saved.comments,
      held: this.openQuestions().map(({ id, file, start, end }) => ({ id, file, start, end })),
      commit: this.commit.taskForSend(this.saved.sendCount),
    };
  }

  commentsText(): string {
    const { comments } = this.saved;
    return comments.length > 0 ? formatCommentsOutput(comments) : '';
  }

  close(): void {
    this.store.whileLocked(() => this.store.deleteOpen(this.id));
  }

  sendRound(): void {
    const snapshot = this.store.snapshotNow();
    const diagrams = this.widgets.diagrams();
    this.update(() => {
      this.commit.cancel();
      const number = this.lastRoundNumber + 1;
      this.store.keepSnapshot(this.open.selectionKey, number, snapshot);
      const round = {
        number,
        sendNumber: this.startNextSend(),
        sentAt: new Date().toISOString(),
        snapshot,
        diagrams,
      };
      this.change({
        comments: this.saved.comments.map((comment) => ({
          ...comment,
          messages: comment.messages.map(({ isEdited: _, ...message }) => ({
            ...message,
            round: message.round ?? number,
          })),
        })),
        rounds: [...this.saved.rounds, round],
        questions: this.openQuestions(),
      });
    });
  }

  recordAgentListening(): void {
    this.store.recordListening(this.id);
  }

  recordAgentWorking(): void {
    if (!isListening(this.store.lastListeningAt(this.id))) {
      this.update(() => this.changeOpen({ agent: atWork(this.open.agent) }));
    }
  }

  recordAgentWaiting(finishedSend?: number): void {
    this.update(() => {
      this.changeOpen({ agent: IDLE });
      if (finishedSend === undefined) {
        return;
      }
      const { rounds } = this.saved;
      if (rounds.some((round) => round.sendNumber === finishedSend && !round.doneAt)) {
        const doneAt = new Date().toISOString();
        this.change({
          rounds: rounds.map((round) =>
            round.sendNumber === finishedSend ? { ...round, doneAt } : round,
          ),
        });
      }
      this.commit.recordSendFinished(finishedSend);
    });
  }

  agentStatus(): AgentStatus {
    const { agent } = this.open;
    const working = isWorking(agent);
    return {
      sendCount: this.saved.sendCount,
      isWorking: working,
      workingSince: working ? agent.workingSince : null,
      isListening: isListening(this.store.lastListeningAt(this.id)),
      untakenQuestionCount: this.untakenQuestions().length,
    };
  }

  askQuestion(asked: NewQuestion): ImmediateQuestion {
    const { id, body, viewing, file, start, end, enclosingName } = asked;
    return this.update(() => {
      const existingQuestion = this.saved.questions.find((question) => question.id === id);
      const isSpot = file && Number.isInteger(start) && Number.isInteger(end);
      if (!body || (!existingQuestion && !isSpot)) {
        throw new ReviewError('invalid', 'A question needs text and a place in the code');
      }
      const message = {
        id: createId(),
        from: 'reviewer' as const,
        body,
        at: new Date().toISOString(),
        ...(viewing && { viewing }),
      };
      const question: ImmediateQuestion = existingQuestion
        ? {
            ...existingQuestion,
            commentId: undefined,
            messages: [...existingQuestion.messages, message],
          }
        : {
            id: createId().slice(0, 8),
            file,
            start,
            end,
            enclosingName,
            messages: [message],
          };
      this.change({
        questions: [
          ...this.saved.questions.filter((other) => other !== existingQuestion),
          question,
        ],
      });
      return question;
    });
  }

  takeQuestions(): TakenQuestions {
    return this.update(() => {
      const questions = this.untakenQuestions();
      if (questions.length === 0) {
        return { text: '', questions };
      }
      const taken = new Set(this.open.takenMessages);
      const text = questions
        .map((question) => {
          const isNewToAgent = !question.messages.some((message) => taken.has(message.id));
          return formatQuestion(question, isNewToAgent);
        })
        .join('\n\n');
      this.changeOpen({
        agent: atWork(this.open.agent),
        takenMessages: [
          ...taken,
          ...questions.flatMap(({ messages }) => messages.map((message) => message.id)),
        ],
      });
      return { text, questions };
    });
  }

  answerQuestion(id: string, body: string): void {
    this.update(() => {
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
    });
  }

  buildQuestion(id: string, answerId: string, note: string): void {
    this.update(() => {
      const question = this.question(id);
      const { file, start, end } = question;
      const body = buildComment(question, answerId, note);
      const on = { file, side: 'new' as const, start, end };
      const { ids } = this.add([{ isReply: false, on, body, author: REVIEWER_AUTHOR }]);
      this.changeQuestion(question, { commentId: ids[0] });
    });
  }

  dropQuestion(id: string): void {
    this.update(() =>
      this.change({ questions: this.saved.questions.filter((question) => question.id !== id) }),
    );
  }

  moveTo(selectionKey: string): void {
    if (selectionKey === this.open.selectionKey) {
      return;
    }
    this.update(() => {
      if (!this.commit.isCommitting()) {
        const { sendCount } = this.saved;
        const saved = this.store.readSaved(selectionKey);
        this.change({ ...saved, sendCount: Math.max(sendCount, saved.sendCount) });
      }
      this.changeOpen({ selectionKey });
    });
  }

  attachWidgets(paths: string[]): void {
    loadWidgetFiles(paths);
    this.update(() => {
      const { options } = this.open;
      const widgetFiles = [...new Set([...(options.widgetFiles ?? []), ...paths])];
      this.changeOpen({ options: { ...options, widgetFiles } });
    });
  }

  hide(globs: string[]): void {
    if (globs.length === 0) {
      throw new ReviewError('invalid', 'Expected at least one glob');
    }
    this.update(() => this.setHidden([...this.saved.hiddenGlobs, ...globs]));
  }

  setHidden(globs: string[]): void {
    this.update(() => this.change({ hiddenGlobs: [...new Set(globs)] }));
  }

  private get saved(): SavedReview {
    return this.unsaved?.saved ?? this.store.readSaved(this.open.selectionKey);
  }

  private get lastRoundNumber(): number {
    return this.saved.rounds.at(-1)?.number ?? 0;
  }

  private update<T>(makeChanges: () => T): T {
    if (this.unsaved) {
      return makeChanges();
    }

    return this.store.whileLocked(() => {
      const open = this.store.readOpen(this.id);
      if (!open) {
        throw new ReviewError('missing', `Review ${this.id} is closed`);
      }
      const before: ReviewFiles = { open, saved: this.store.readSaved(open.selectionKey) };
      this.unsaved = before;
      try {
        const result = makeChanges();
        this.save(before, this.unsaved);
        return result;
      } finally {
        this.unsaved = undefined;
      }
    });
  }

  private save(before: ReviewFiles, after: ReviewFiles): void {
    const { open, saved } = after;
    const isOnOtherSelection = open.selectionKey !== before.open.selectionKey;
    const isSavedReplaced = saved !== before.saved;
    if (isOnOtherSelection || isSavedReplaced) {
      this.store.writeSaved(open.selectionKey, saved);
    }
    const needsReload = isOnOtherSelection || isSavedReplaced || open.commit !== before.open.commit;
    if (needsReload || open !== before.open) {
      this.store.writeOpen({ ...open, version: open.version + (needsReload ? 1 : 0) });
    }
    if (isSavedReplaced) {
      for (const other of this.store.readOpenWithSelection(open.selectionKey)) {
        if (other.id !== open.id) {
          this.store.writeOpen({ ...other, version: other.version + 1 });
        }
      }
    }
  }

  private change(changed: Partial<SavedReview>): void {
    this.changeUnsaved(({ saved, open }) => ({ open, saved: { ...saved, ...changed } }));
  }

  private changeOpen(changed: Partial<OpenReview>): void {
    this.changeUnsaved(({ saved, open }) => ({ saved, open: { ...open, ...changed } }));
  }

  private changeUnsaved(change: (files: ReviewFiles) => ReviewFiles): void {
    if (!this.unsaved) {
      throw new Error('A review changes only inside update()');
    }
    this.unsaved = change(this.unsaved);
  }

  private startNextSend(): number {
    this.change({ sendCount: this.saved.sendCount + 1 });
    if (isListening(this.store.lastListeningAt(this.id))) {
      this.changeOpen({ agent: atWork(this.open.agent) });
    }
    return this.saved.sendCount;
  }

  private changeComments(
    edit: (comments: ReviewContents['comments']) => ReviewContents['comments'] | null,
  ): void {
    this.update(() => {
      const comments = edit(this.saved.comments);
      if (!comments) {
        throw new ReviewError('missing', 'No such comment');
      }
      this.change({ comments });
    });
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
    const taken = new Set(this.open.takenMessages);
    return this.openQuestions().filter(
      (question) => isUnanswered(question) && !taken.has(question.messages.at(-1)?.id ?? ''),
    );
  }
}
