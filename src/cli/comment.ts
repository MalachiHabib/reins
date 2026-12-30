import { Command, Option } from 'commander';

import type { Handoff, TakenQuestions } from '@/review/agentStatus';
import { EXAMPLE_COMMENTS, parseComments } from '@/review/commentInput';
import { WHOLE_REVIEW } from '@/review/comments';
import { findReview } from '@/review/openReviews';
import type { Review } from '@/review/review';

import {
  failCommand,
  type ForReview,
  jsonOption,
  type JsonOption,
  findReviewAndRecordWork,
  reviewOption,
} from '@/cli/command';
import { detectStdinSource, parseCommentJson, readStdin } from '@/cli/utils';

const howToAnswer = (review: string) =>
  [
    `Answer with: reins question answer --review ${review} <id> "<markdown>" (or on stdin).`,
    "Show it rather than describe it: a ```mermaid diagram, or a line that is only `path:from-to`, which reins draws as that code. Don't change any code; the reviewer sends a comment when they want it built.",
  ].join('\n');

const COMMENT_SHAPE = `
Comment JSON is one object, or an array like this one:
[
${EXAMPLE_COMMENTS.map((comment) => `  ${JSON.stringify(comment)}`).join(',\n')}
]

A "line" is a number or a { start, end } range, on the "new" or "old" side of the diff.
"filePath": "${WHOLE_REVIEW}" is for the whole review. A reply without a threadId goes to the thread at
its filePath and position. Check "warnings" in the output: it names comments on no line of the review.`;

const WAIT_SHAPE = `
With --json, prints one object:
  event      "sent", "question" (asked before sending) or "closed" (exit code 2)
  after      the send number to pass to --after next time
  threads    after a send, every thread, as in \`reins comment get --format json\`
  held       code still being designed with the reviewer: don't change it yet
  questions  immediate questions, each with its id and place: answer with \`reins question answer\`
  commit     null, or { action: "propose" | "commit" | "push", message, notes }`;

type WaitResult = Handoff & {
  event: 'sent' | 'question' | 'closed';
  after: number;
  questions: TakenQuestions['questions'];
};

const NOTHING_SENT: Handoff = { threads: [], held: [], commit: null };

const print = (result: unknown) => console.log(JSON.stringify(result));
const printWaitResult = (result: WaitResult) => print(result);

async function readCommentJson(): Promise<string> {
  if (detectStdinSource() === 'tty') {
    throw new Error('Provide comment JSON as an argument or via stdin');
  }
  const json = await readStdin();
  if (!json.trim()) {
    throw new Error('No comment JSON received from stdin');
  }
  return json;
}

type WaitOptions = ForReview & JsonOption & { after?: number; interval: number };

async function wait(options: WaitOptions): Promise<void> {
  const { after, interval } = options;
  const review = findReview(options.review, { near: process.cwd() });
  review.recordAgentListening();
  const { sendCount } = review.agentStatus();
  const lastSeenSend = after ?? sendCount;
  if (sendCount <= lastSeenSend) {
    review.recordAgentWaiting(after);
  }

  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, interval));
    if (!review.isOpen) {
      printClosed(review, lastSeenSend, options);
      return;
    }
    review.recordAgentListening();
    const status = review.agentStatus();
    const hasNewSend = status.sendCount > lastSeenSend;
    if (!hasNewSend && !status.untakenQuestionCount) {
      continue;
    }
    const taken = review.takeQuestions();
    if (hasNewSend) {
      printSend(review, status.sendCount, taken, options);
    } else {
      printQuestions(review, lastSeenSend, taken, options);
    }
    return;
  }
}

function printClosed(review: Review, lastSeenSend: number, output: JsonOption): void {
  if (output.json) {
    printWaitResult({ event: 'closed', after: lastSeenSend, questions: [], ...NOTHING_SENT });
  } else {
    console.log(`Review ${review.id} is closed.`);
  }
  process.exitCode = 2;
}

function printSend(
  review: Review,
  sendNumber: number,
  taken: TakenQuestions,
  output: JsonOption,
): void {
  const { text, questions } = taken;
  if (output.json) {
    printWaitResult({ event: 'sent', after: sendNumber, questions, ...review.handoff() });
    return;
  }
  if (text) {
    console.log(`${text}\n\n${howToAnswer(review.id)}`);
  }
  console.log(review.textForAgent().trim() || 'No comments.');
  console.log(`Send #${sendNumber}. Wait for the next one with --after ${sendNumber}.`);
}

function printQuestions(
  review: Review,
  lastSeenSend: number,
  taken: TakenQuestions,
  output: JsonOption,
): void {
  const { text, questions } = taken;
  if (output.json) {
    printWaitResult({ event: 'question', after: lastSeenSend, questions, ...NOTHING_SENT });
    return;
  }
  console.log(`${text}\n\n${howToAnswer(review.id)}`);
  console.log(`Nothing was sent. Wait again with --after ${lastSeenSend}.`);
}

function remove(review: Review, ids: string[]): void {
  const resolved: string[] = [];
  const errors: { threadId: string; error: string }[] = [];
  for (const threadId of ids) {
    try {
      review.remove(threadId);
      resolved.push(threadId);
    } catch (error) {
      errors.push({ threadId, error: error instanceof Error ? error.message : 'Unknown error' });
    }
  }
  print({ success: errors.length === 0, resolved, errors });
  if (errors.length > 0) {
    process.exit(1);
  }
}

export function createCommentCommand(): Command {
  const comment = new Command('comment').description(
    'Add, retrieve, or resolve comments on an open review',
  );

  comment
    .command('add')
    .description('Add comments to an open review')
    .argument('[json]', 'comment JSON, an object or array (default: stdin)')
    .addOption(reviewOption())
    .addHelpText('after', COMMENT_SHAPE)
    .action(async (json: string | undefined, options: ForReview) => {
      try {
        const comments = parseCommentJson(json ?? (await readCommentJson()));
        const { ids, warnings } = await findReviewAndRecordWork(options).addAndCheck(
          parseComments(comments),
        );
        print({ success: true, count: comments.length, ids, warnings });
      } catch (error) {
        failCommand(error);
      }
    });

  comment
    .command('ack')
    .description('Mark comment threads as seen without replying, by thread ID or file:Lline')
    .argument('<threads...>', 'thread IDs or locations like src/app.ts:L42')
    .addOption(reviewOption())
    .option('--author <name>', 'who acknowledges, shown as "Seen by <name>"', 'Agent')
    .action((names: string[], options: ForReview & { author: string }) => {
      try {
        const author = options.author.trim() || undefined;
        const ids = findReviewAndRecordWork(options).acknowledge(names, author);
        print({ success: true, acknowledged: ids });
      } catch (error) {
        failCommand(error);
      }
    });

  comment
    .command('get')
    .description('Retrieve comments from an open review')
    .addOption(reviewOption())
    .addOption(
      new Option('--format <format>', 'output format').choices(['text', 'json']).default('text'),
    )
    .action((options: ForReview & { format: string }) => {
      try {
        const review = findReviewAndRecordWork(options);
        if (options.format === 'json') {
          print({ version: review.version, ...review.contents });
          return;
        }
        const text = review.textForAgent();
        if (text.trim()) {
          console.log(text);
        }
      } catch (error) {
        failCommand(error);
      }
    });

  comment
    .command('wait')
    .description(
      'Wait until the reviewer presses "Send to agent", then print their comments. A chat message starting "Hide from the diff:" asks you to run `reins noise hide`.',
    )
    .addOption(reviewOption())
    .option('--after <send>', 'wait for a send after this send number', parseInt)
    .option(
      '--interval <ms>',
      'how often to check, in milliseconds',
      (value) => parseInt(value, 10),
      1500,
    )
    .addOption(jsonOption())
    .addHelpText('after', WAIT_SHAPE)
    .action((options: WaitOptions) =>
      wait(options).catch((error: unknown) => failCommand(error, options)),
    );

  comment
    .command('resolve')
    .alias('remove')
    .description('Resolve (remove) comment threads on an open review')
    .argument('<threadIds...>', 'thread IDs to resolve')
    .addOption(reviewOption())
    .action((ids: string[], options: ForReview) => {
      let review: Review;
      try {
        review = findReviewAndRecordWork(options);
      } catch (error) {
        return failCommand(error);
      }
      remove(review, ids);
    });

  return comment;
}
