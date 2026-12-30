import { createHash } from 'node:crypto';
import { basename } from 'node:path';

import express, { type Router } from 'express';

import { FileWatcherService } from '@/git/file-watcher';
import { ReviewedDiff } from '@/git/reviewedDiff';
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

export async function serveReview(found: Review): Promise<ServedReview> {
  const { repoPath, options } = found.open;
  const store = ReviewStore.in(repoPath);
  const diff = new ReviewedDiff(options, repoPath);
  const review = new Review(store, found.open, diff);
  const changes = new RoundChanges({
    read: () => review.contents,
    store,
    repoPath,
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
      describe: () => describe(review),
    }),
  );
  router.use(fileRoutes({ diff, repoPath }));
  router.use(reviewRoutes({ review, changes, diff }));

  const fileWatcher = new FileWatcherService();
  if (options.diffMode) {
    try {
      await fileWatcher.start(options.diffMode, repoPath, () => {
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
    state: () => ({ code: readCodeVersion(), talk: review.version, agent: review.submissions() }),
    close: () => fileWatcher.stop(),
  };
}

function describe({ open, widgets: files }: Review): Partial<DiffResponse> {
  const { repoPath, hue, options } = open;
  const widgets = files.read();
  return {
    clearComments: options.clearComments,
    repositoryId: createHash('sha256').update(repoPath).digest('hex'),
    title: options.title,
    description: options.description,
    view: options.view,
    repoName: basename(repoPath),
    branch: branchLabel(repoPath, options.selection.targetCommitish),
    hue,
    widgets: widgets.length > 0 ? widgets : undefined,
  };
}
