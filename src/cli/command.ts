import { Option } from 'commander';

import { findReview } from '@/review/openReviews';
import type { Review } from '@/review/review';

export type ForReview = { review: string };

export const reviewOption = () =>
  new Option('--review <id>', 'the review, as printed at launch').makeOptionMandatory();

export function findReviewAndRecordWork(options: ForReview): Review {
  const review = findReview(options.review, { near: process.cwd() });
  review.recordAgentWorking();
  return review;
}

export type JsonOption = { json?: boolean };

export const jsonOption = () => new Option('--json', 'print the result, or the error, as JSON');

export function printResult(output: JsonOption, text: string, result: object = {}): void {
  console.log(output.json ? JSON.stringify({ success: true, ...result }) : text);
}

export function failCommand(error: unknown, output: JsonOption = {}): never {
  const reason = error instanceof Error ? error.message : 'Unknown error';
  console.error(
    output.json ? JSON.stringify({ success: false, error: reason }) : `Error: ${reason}`,
  );
  process.exit(1);
}
