import { Command } from 'commander';

import { failCommand, type ForReview, reviewForAgent, reviewOption } from '@/cli/command';

export function createNoiseCommand(): Command {
  const noise = new Command('noise').description('Change what a running reins review hides');

  noise
    .command('hide')
    .description('Hide files matching globs in this review')
    .argument('<globs...>', 'file globs, like "**/*.generated.ts"')
    .addOption(reviewOption())
    .action((globs: string[], opts: ForReview) => {
      try {
        const review = reviewForAgent(opts);
        review.hide(globs.map((glob) => glob.trim()).filter(Boolean));
        const { hidden } = review.contents;
        console.log(JSON.stringify({ success: true, hidden }));
      } catch (error) {
        failCommand(error);
      }
    });

  return noise;
}
