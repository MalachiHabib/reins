import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { tryGit } from '@/git/git';
import { isWorkingTreeTarget, ReviewedDiff } from '@/git/reviewedDiff';
import type { OpenedReview, ReviewOptions } from '@/types/reviews';
import { getDiffSelectionKey } from '@/utils/diffSelection';

import { IDLE } from '@/review/agentPresence';
import { parseComments } from '@/review/commentInput';
import { ReviewError } from '@/review/model';
import { Review } from '@/review/review';
import { type OpenReview, ReviewStore } from '@/review/reviewStore';
import { rememberRepo, reviewFolders } from '@/review/savedReviews';

const REVIEW_HUES = [215, 28, 140, 275, 330, 180, 0, 50, 245, 90, 300, 195];
const NOT_REMEMBERED =
  'The reins page cannot show this review yet: this repo is not in its list, and the list cannot be written from here. Run `reins` in this repo once from your own terminal.';

export async function openReview({
  comments = [],
  repoPath: wantedPath = process.cwd(),
  ...options
}: ReviewOptions): Promise<OpenedReview> {
  const repoPath = resolve(wantedPath);
  const diff = new ReviewedDiff(options, repoPath);
  await diff.validate();
  const loaded = await diff.load(false);
  const newComments = parseComments(comments);

  const store = ReviewStore.in(repoPath);
  const key = getDiffSelectionKey(diff.resolvedSelection(loaded));
  const id = reviewId(repoPath, options);
  const others = listReviews(repoPath).filter((review) => review.id !== id);
  const opened = store.locked(() => {
    if (options.clearComments) {
      store.clear(key);
    }
    const previous = store.readOpen(id);
    const open: OpenReview = {
      id,
      key,
      repoPath,
      branch: branchLabel(repoPath, options.selection.targetCommitish),
      hue: previous?.hue ?? pickHue(others),
      startedAt: new Date().toISOString(),
      version: (previous?.version ?? 0) + 1,
      options: withKeptWidgets(options, previous),
      commit: { request: null },
      agent: IDLE,
      takenMessages: [],
    };
    store.writeOpen(open);
    return open;
  });
  const warnings = rememberRepo(repoPath) ? [] : [NOT_REMEMBERED];
  if (newComments.length > 0) {
    const added = await new Review(store, opened, diff).addAndCheck(newComments);
    warnings.push(...added.warnings);
  }
  return { id, isEmpty: loaded.isEmpty ?? false, warnings };
}

export function listReviews(repoPath?: string): Review[] {
  return reviewFolders(repoPath)
    .flatMap((folder) =>
      ReviewStore.openIn(folder)
        .filter((open) => existsSync(open.repoPath))
        .map((open) => new Review(new ReviewStore(folder, open.repoPath), open)),
    )
    .toSorted((a, b) => a.open.startedAt.localeCompare(b.open.startedAt));
}

export function findReview(id: string, repoPath?: string): Review {
  const reviews = listReviews(repoPath);
  const found = reviews.find((review) => review.id === id);
  if (found) {
    return found;
  }
  const others =
    reviews.length > 0
      ? `Open reviews: ${reviews.map((review) => review.id).join(', ')}`
      : 'None are open';
  throw new ReviewError('missing', `No open review "${id}". ${others}.`);
}

export function closeEveryReview(repoPath?: string): void {
  for (const review of listReviews(repoPath)) {
    review.close();
  }
}

function reviewId(repoPath: string, { selection }: ReviewOptions): string {
  return createHash('sha256')
    .update(`${repoPath}\n${getDiffSelectionKey(selection)}`)
    .digest('hex')
    .slice(0, 8);
}

export function branchLabel(repoPath: string, target: string): string {
  if (!isWorkingTreeTarget(target)) {
    return target;
  }
  return tryGit(repoPath, ['rev-parse', '--abbrev-ref', 'HEAD']) ?? target;
}

function pickHue(others: Review[]): number {
  const uses = (hue: number) => others.filter((review) => review.open.hue === hue).length;
  return REVIEW_HUES.reduce((best, hue) => (uses(hue) < uses(best) ? hue : best));
}

function withKeptWidgets(
  options: OpenReview['options'],
  previous: OpenReview | undefined,
): OpenReview['options'] {
  const { widgets = [], widgetFiles = [], clearComments } = options;
  if (!previous || clearComments || widgets.length > 0 || widgetFiles.length > 0) {
    return options;
  }
  return {
    ...options,
    widgets: previous.options.widgets,
    widgetFiles: previous.options.widgetFiles,
  };
}
