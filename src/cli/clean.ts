import { createInterface } from 'node:readline/promises';

import { Command } from 'commander';

import { closeEveryReview } from '@/review/openReviews';
import { deleteSavedReviews, findSavedReviews } from '@/review/savedReviews';

import { stopHub } from '@/cli/hub';
import { failCommand } from '@/cli/command';

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

async function askToConfirm(): Promise<boolean> {
  if (!process.stdin.isTTY) {
    throw new Error(
      'Nothing was deleted. Run it in a terminal, or add --yes to skip the question.',
    );
  }
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await prompt.question("\nDelete all of it? This can't be undone. (y/N): ");
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    prompt.close();
  }
}

export function createCleanCommand(): Command {
  return new Command('clean')
    .description('Close every review and delete all saved comments and rounds, in every repo')
    .option('-y, --yes', 'delete without asking')
    .action(async (options: { yes?: boolean }) => {
      try {
        const saved = findSavedReviews({ near: process.cwd() });
        if (saved.length > 0) {
          console.log('Saved reviews:');
          for (const { gitFolder: gitDir, files, refs } of saved) {
            console.log(
              `  ${gitDir}: ${count(files.length, 'review')}, ${count(refs.length, 'code snapshot')}`,
            );
          }
        } else {
          console.log('No saved reviews found.');
        }
        console.log('Every open review closes too. Your settings and your code stay.');
        if (!options.yes && !(await askToConfirm())) {
          console.log('Nothing was deleted.');
          return;
        }
        closeEveryReview({ near: process.cwd() });
        await stopHub();
        deleteSavedReviews(findSavedReviews({ near: process.cwd() }));
        console.log('Done. Every review is closed and its comments are gone.');
      } catch (error) {
        failCommand(error);
      }
    });
}
