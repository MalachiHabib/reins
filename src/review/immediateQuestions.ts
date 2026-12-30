import type { ImmediateQuestion, QuestionMessage, CodeSpot } from '@/review/model';

const formatSpot = (spot: CodeSpot): string =>
  spot.start === spot.end
    ? `${spot.file}:L${spot.start}`
    : `${spot.file}:L${spot.start}-L${spot.end}`;

export const isOpenQuestion = (
  question: ImmediateQuestion,
  commentIds: ReadonlySet<string>,
): boolean => question.commentId === undefined || !commentIds.has(question.commentId);

export const isUnanswered = (question: ImmediateQuestion): boolean =>
  question.messages.at(-1)?.from === 'reviewer';

const formatMessage = (message: QuestionMessage) => {
  const who = message.from === 'reviewer' ? 'Reviewer' : 'You';
  const where = message.viewing ? ` (looking at ${message.viewing})` : '';
  return `${who}${where}: ${message.body}`;
};

export function formatQuestion(question: ImmediateQuestion, isNewToAgent: boolean): string {
  const lastAnswer = question.messages.map((message) => message.from).lastIndexOf('agent');
  const messages = isNewToAgent ? question.messages : question.messages.slice(lastAnswer + 1);
  const name = question.enclosingName ? ` (${question.enclosingName})` : '';
  return [
    `Immediate question ${question.id} on ${formatSpot(question)}${name}`,
    ...messages.map(formatMessage),
  ].join('\n');
}

export function formatOpenQuestions(questions: ImmediateQuestion[]): string {
  if (questions.length === 0) {
    return '';
  }
  return [
    "Still being designed with the reviewer. Don't change this code yet; do everything else:",
    ...questions.map((question) => `- ${formatSpot(question)}`),
  ].join('\n');
}

export function buildComment(question: ImmediateQuestion, answerId: string, note = ''): string {
  const index = question.messages.findIndex((message) => message.id === answerId);
  const asked = question.messages
    .slice(0, index)
    .findLast((message) => message.from === 'reviewer')?.body;
  return [`Build this: ${asked ?? ''}`.trim(), question.messages[index]?.body, note.trim()]
    .filter(Boolean)
    .join('\n\n');
}
