import { Command } from 'commander';

import {
  failCommand,
  type ForReview,
  jsonOption,
  type JsonOption,
  printResult,
  findReviewAndRecordWork,
  reviewOption,
} from '@/cli/command';
import { detectStdinSource, readStdin } from '@/cli/utils';

export function createQuestionCommand(): Command {
  const question = new Command('question').description(
    'Answer immediate questions the reviewer asks while looking closer at code',
  );

  question
    .command('answer')
    .description('Answer an immediate question from `reins comment wait`, in markdown')
    .argument('<id>', 'the question id')
    .argument('[body]', 'the answer (default: stdin)')
    .addOption(reviewOption())
    .addOption(jsonOption())
    .action(async (id: string, body: string | undefined, options: ForReview & JsonOption) => {
      try {
        const text = body ?? (detectStdinSource() === 'tty' ? '' : await readStdin());
        findReviewAndRecordWork(options).answerQuestion(id, text.trim());
        printResult(options, 'Answered. Wait for the reviewer with `reins comment wait`.');
      } catch (error) {
        failCommand(error, options);
      }
    });

  return question;
}
