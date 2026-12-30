import { Command } from 'commander';

import {
  failCommand,
  type ForReview,
  jsonOption,
  type JsonOption,
  printResult,
  reviewForAgent,
  reviewOption,
} from '@/cli/command';

export function createCommitCommand(): Command {
  const commit = new Command('commit').description(
    'Propose a commit message to the reviewer on an open review',
  );

  commit
    .command('propose')
    .description('Show a commit message to the reviewer for approval')
    .addOption(reviewOption())
    .requiredOption('--message <message>', 'the proposed commit message')
    .addOption(jsonOption())
    .action((opts: ForReview & { message: string } & JsonOption) => {
      try {
        reviewForAgent(opts).commit.propose(opts.message.trim());
        printResult(opts, 'Proposed. Wait for the reviewer with `reins comment wait`.');
      } catch (error) {
        failCommand(error, opts);
      }
    });

  return commit;
}
