import { type NextFunction, type Request, type Response, Router } from 'express';

import { nameAt } from '@/git/lookAround';
import type { ReviewedDiff } from '@/git/reviewedDiff';
import { parseComments } from '@/review/commentInput';
import { type CodeSpot, ReviewError } from '@/review/model';
import type { Review } from '@/review/review';
import type { RoundChanges } from '@/review/roundChanges';

type Options = { review: Review; changes: RoundChanges; diff: ReviewedDiff };

const STATUS = { invalid: 400, missing: 404, conflict: 409 };

function text(req: Request, name: string): string {
  const value = (req.body as Record<string, unknown> | undefined)?.[name];
  return typeof value === 'string' ? value.trim() : '';
}

const isGlob = (glob: unknown): glob is string => typeof glob === 'string' && glob.trim() !== '';

function globs(req: Request): string[] {
  const raw = (req.body as { globs?: unknown } | undefined)?.globs;
  if (!Array.isArray(raw) || !raw.every(isGlob)) {
    throw new ReviewError('invalid', 'Expected a list of globs');
  }
  return raw.map((glob) => glob.trim());
}

export function reviewRoutes(options: Options): Router {
  const { review, changes, diff } = options;
  const router = Router();
  const contents = () => ({ version: review.version, ...review.contents });

  router.get('/api/review', (_req, res) => {
    res.json(contents());
  });

  router.post('/api/comments', async (req, res) => {
    const { ids, warnings } = await review.addAndCheck(parseComments(req.body));
    res.json({ ...contents(), ids, warnings });
  });
  router.patch('/api/comments/:id/messages/:messageId', (req, res) => {
    review.edit(req.params.id, req.params.messageId, text(req, 'body'));
    res.json(contents());
  });
  router.delete('/api/comments/:id{/messages/:messageId}', (req, res) => {
    review.remove(req.params.id, req.params.messageId);
    res.json(contents());
  });

  router.post('/api/sends', (_req, res) => {
    review.sendRound();
    res.json(contents());
  });
  router.get('/api/rounds/histories', (_req, res) => {
    res.json(changes.histories());
  });
  router.get('/api/rounds/:n/also', (req, res) => {
    res.json({ files: changes.changesOutsideThreads(Number(req.params.n)) });
  });
  router.get('/api/rounds/:n/changes', (req, res) => {
    res.json({ files: changes.linesChangedSince(Number(req.params.n)) });
  });
  router.get('/api/rounds/:n/diff', (req, res) => {
    res.json({ files: changes.filesChangedIn(Number(req.params.n)) });
  });

  router.post('/api/questions', async (req, res) => {
    const { id, start, end } = (req.body ?? {}) as Partial<CodeSpot> & { id?: string };
    const spot = { file: text(req, 'file'), start: Number(start), end: Number(end) };
    const enclosingName = await nameAt(diff, spot.file, spot.start);
    const question = review.askQuestion({
      ...spot,
      id,
      enclosingName,
      body: text(req, 'body'),
      viewing: text(req, 'viewing'),
    });
    res.json({ ...contents(), question });
  });
  router.post('/api/questions/:id/build', (req, res) => {
    review.buildQuestion(req.params.id, text(req, 'answerId'), text(req, 'note'));
    res.json(contents());
  });
  router.delete('/api/questions/:id', (req, res) => {
    review.dropQuestion(req.params.id);
    res.json(contents());
  });

  router.put('/api/hidden', (req, res) => {
    review.setHidden(globs(req));
    res.json(contents());
  });

  router.get('/api/commit', (_req, res) => {
    res.json(review.commit.state());
  });
  router.post('/api/commit/request', (req, res) => {
    review.commit.askForMessage(text(req, 'notes'));
    res.json(review.commit.state());
  });
  router.post('/api/commit/approve', (req, res) => {
    review.commit.approve(text(req, 'message'));
    res.json(review.commit.state());
  });
  router.post('/api/commit/push', (_req, res) => {
    review.commit.askForPush();
    res.json(review.commit.state());
  });

  router.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (!(error instanceof ReviewError)) {
      next(error);
      return;
    }
    res.status(STATUS[error.reason]).json({ error: error.message });
  });

  return router;
}
