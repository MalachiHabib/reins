import { createHash } from 'node:crypto';
import { basename } from 'node:path';

import express, { type Router } from 'express';

import { FileWatcherService } from '@/git/file-watcher';
import { ReviewedDiff } from '@/git/reviewedDiff';
import { Worktree } from '@/git/worktree';
import { branchLabel } from '@/review/openReviews';
import { Review } from '@/review/review';
import { ReviewStore } from '@/review/reviewStore';
import { RoundChanges } from '@/review/roundChanges';
import type { ReviewState } from '@/types/reviews';
import type { DiffResponse } from '@/types/diff';
import { getDiffSelectionKey } from '@/utils/diffSelection';

import { diffRoutes } from '@/server/routes/diff';
import { fileRoutes } from '@/server/routes/files';
import { reviewRoutes } from '@/server/routes/review';

export type ServedReview = {
  router: Router;
  state: () => ReviewState;
  close: () => Promise<void>;
};

export async function serveReview(listedReview: Review): Promise<ServedReview> {
  const { options } = listedReview.open;
  const worktree = new Worktree(listedReview.open.repoPath);
  const store = ReviewStore.forWorktree(worktree);
  const diff = new ReviewedDiff(options, worktree);
  const review = new Review(store, listedReview.open, diff);
  const changes = new RoundChanges({
    read: () => review.contents,
    store,
    parser: diff.parser,
  });

  let codeVersion = Date.now();
  let widgetStamp = review.widgets.stamp();
  const readCodeVersion = () => {
    const stamp = review.widgets.stamp();
    if (stamp !== widgetStamp) {
      widgetStamp = stamp;
      codeVersion += 1;
    }
    return codeVersion;
  };

  const router = express.Router();
  router.use(express.json());
  router.use(
    diffRoutes({
      diff,
      codeVersion: readCodeVersion,
      onLoad: (loaded) => review.moveTo(getDiffSelectionKey(diff.resolvedSelection(loaded))),
      describe: () => describe(review, worktree),
    }),
  );
  router.use(fileRoutes({ diff, worktree }));
  router.use(reviewRoutes({ review, changes, diff }));

  const fileWatcher = new FileWatcherService();
  if (options.diffMode) {
    try {
      await fileWatcher.start(options.diffMode, worktree.path, () => {
        diff.invalidate();
        codeVersion += 1;
      });
    } catch (error) {
      console.warn('⚠️  File watcher failed to start:', error);
      console.warn('   Continuing without file watching...');
    }
  }

  return {
    router,
    state: () => ({
      codeVersion: readCodeVersion(),
      reviewVersion: review.version,
      agent: review.agentStatus(),
    }),
    close: () => fileWatcher.stop(),
  };
}

function describe(review: Review, worktree: Worktree): Partial<DiffResponse> {
  const { hue, options } = review.open;
  const widgets = review.widgets.read();
  return {
    clearComments: options.clearComments,
    repositoryId: createHash('sha256').update(worktree.path).digest('hex'),
    title: options.title,
    description: options.description,
    view: options.view,
    repoName: basename(worktree.path),
    branch: branchLabel(worktree, options.selection.targetCommitish),
    hue,
    widgets: widgets.length > 0 ? widgets : undefined,
  };
}
