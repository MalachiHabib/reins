import { Command } from 'commander';

import { findReview } from '@/review/openReviews';

import {
  failCommand,
  type ForReview,
  jsonOption,
  type JsonOption,
  printResult,
  reviewOption,
} from '@/cli/command';

export function createStopCommand(): Command {
  return new Command('stop')
    .description('Close a review. Its comments stay saved for the next launch')
    .addOption(reviewOption())
    .addOption(jsonOption())
    .action(({ review, ...output }: ForReview & JsonOption) => {
      try {
        findReview(review, { near: process.cwd() }).close();
        printResult(output, `Closed review ${review}.`, { closed: review });
      } catch (error) {
        failCommand(error, output);
      }
    });
}
