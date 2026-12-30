import type { Server } from 'node:http';
import { basename } from 'node:path';

import express from 'express';

import { getAgentState } from '@/review/agentStatus';
import { ReviewError } from '@/review/model';
import { findReview, listReviews } from '@/review/openReviews';
import type { Review } from '@/review/review';
import type { PageState, ReviewSummary } from '@/types/reviews';

import { ownRequestsOnly } from '@/server/ownRequestsOnly';
import { pageRoutes } from '@/server/routes/page';
import { type ServedReview, serveReview } from '@/server/serveReview';
import {
  parseUserSettingsPatch,
  readUserConfig,
  updateUserClientSettings,
} from '@/utils/user-config';

const PAGE_CLOSE_GRACE_MS = 2000;

export function startHub(
  port: number,
  host: string,
  pageCloseGraceMs = PAGE_CLOSE_GRACE_MS,
): Promise<Server> {
  const app = express();
  app.use(ownRequestsOnly(host));
  const servedReviews = new Map<string, Promise<ServedReview>>();
  const viewedLaunchIds = new Set<string>();
  const openPageIds = new Set<string>();
  let appearance: unknown;

  const stopServing = async (launchId: string) => {
    const serving = servedReviews.get(launchId);
    servedReviews.delete(launchId);
    await (await serving?.catch(() => undefined))?.close();
  };

  const serve = (review: Review): Promise<ServedReview> => {
    const launchId = launchIdOf(review);
    const serving = servedReviews.get(launchId) ?? serveReview(review);
    servedReviews.set(launchId, serving);
    serving.catch(() => servedReviews.delete(launchId));
    return serving;
  };

  const listReviewsAndStopClosed = (): Review[] => {
    const reviews = listReviews();
    const openLaunchIds = new Set(reviews.map(launchIdOf));
    for (const launchId of servedReviews.keys()) {
      if (!openLaunchIds.has(launchId)) {
        void stopServing(launchId);
      }
    }
    return reviews;
  };

  const closeReviewsLeftBehind = () => {
    if (openPageIds.size > 0) {
      return;
    }
    for (const review of listReviewsAndStopClosed()) {
      if (review.open.options.endsWithPage && viewedLaunchIds.has(launchIdOf(review))) {
        review.close();
      }
    }
  };

  app.get('/api/reviews', (_req, res) => {
    res.json(listReviewsAndStopClosed().map(summaryOf));
  });

  app.get('/api/state', async (req, res) => {
    const { page, review: id } = req.query;
    if (typeof page === 'string') {
      openPageIds.add(page);
    }
    const reviews = listReviewsAndStopClosed();
    const shown = reviews.find((review) => review.id === id);
    if (shown) {
      viewedLaunchIds.add(launchIdOf(shown));
    }
    res.json({
      reviews: reviews.map(summaryOf),
      appearance,
      review: shown && (await serve(shown)).state(),
    } satisfies PageState);
  });

  app.post('/api/pages/:page/leave', (req, res) => {
    openPageIds.delete(req.params.page);
    setTimeout(closeReviewsLeftBehind, pageCloseGraceMs).unref();
    res.end();
  });

  app.get('/api/user-settings', async (_req, res) => {
    res.json(await readUserConfig());
  });

  app.put('/api/user-settings', express.json(), async (req, res) => {
    const patch = parseUserSettingsPatch(req.body);
    if (!patch) {
      res.status(400).json({ error: 'Invalid user settings payload' });
      return;
    }
    try {
      const config = await updateUserClientSettings(patch);
      if ('appearance' in patch) {
        appearance = patch.appearance;
      }
      res.json(config);
    } catch (error) {
      console.error('Error saving user settings:', error);
      res.status(500).json({ error: 'Failed to save user settings' });
    }
  });

  app.use('/r/:id', async (req, res, next) => {
    if (!req.path.startsWith('/api/')) {
      next();
      return;
    }
    try {
      const { router } = await serve(findReview(req.params.id));
      router(req, res, next);
    } catch (error) {
      if (!(error instanceof ReviewError)) {
        throw error;
      }
      res.status(404).json({ error: error.message });
    }
  });

  app.use(pageRoutes());

  return new Promise((resolve, reject) => {
    const server = app.listen(port, host, (error?: Error) =>
      error ? reject(error) : resolve(server),
    );
    app.delete('/api/server', (_req, res) => {
      res.json({ stopped: true });
      server.close();
      server.closeIdleConnections();
      setTimeout(() => server.closeAllConnections(), 100).unref();
    });
    server.on('close', () => {
      for (const launchId of servedReviews.keys()) {
        void stopServing(launchId);
      }
    });
  });
}

const launchIdOf = (review: Review): string => `${review.id} ${review.open.startedAt}`;

function summaryOf(review: Review): ReviewSummary {
  const { id, startedAt, repoPath, branch, hue, options } = review.open;
  const status = review.agentStatus();
  return {
    id,
    startedAt,
    repoName: basename(repoPath),
    branch,
    title: options.title,
    description: options.description,
    hue,
    commentCount: review.contents.comments.length,
    agent: getAgentState(status),
    workingSince: status.workingSince ?? undefined,
  };
}
