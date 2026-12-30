import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import express from 'express';

import { findReview, openReview } from '@/review/openReviews';
import type { Review } from '@/review/review';
import type { ReviewOptions } from '@/types/reviews';

import { serveReview } from '@/server/serveReview';

export async function serveTestReview(options: ReviewOptions): Promise<{
  port: number;
  url: string;
  review: Review;
  server: Server;
}> {
  const { id } = await openReview(options);
  const review = findReview(id, { near: options.repoPath });
  const served = await serveReview(review);
  const app = express().use(served.router);
  const server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, 'localhost', () => resolve(listening));
  });
  server.on('close', () => void served.close());
  const { port } = server.address() as AddressInfo;
  return { port, url: `http://localhost:${port}`, review, server };
}
