import { Option } from 'commander';

import { findReview } from '@/review/openReviews';
import type { Review } from '@/review/review';

export type ForReview = { review: string };

export const reviewOption = () =>
  new Option('--review <id>', 'the review, as printed at launch').makeOptionMandatory();

export function reviewForAgent({ review: id }: ForReview): Review {
  const review = findReview(id, { near: process.cwd() });
  review.agentIsWorking();
  return review;
}

export type JsonOption = { json?: boolean };

export const jsonOption = () => new Option('--json', 'print the result, or the error, as JSON');

export function printResult({ json }: JsonOption, text: string, result: object = {}): void {
  console.log(json ? JSON.stringify({ success: true, ...result }) : text);
}

export function failCommand(error: unknown, { json }: JsonOption = {}): never {
  const reason = error instanceof Error ? error.message : 'Unknown error';
  console.error(json ? JSON.stringify({ success: false, error: reason }) : `Error: ${reason}`);
  process.exit(1);
}
