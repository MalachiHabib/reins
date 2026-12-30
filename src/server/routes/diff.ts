import { Router } from 'express';

import type { DiffResponse } from '@/types/diff';
import type { ReviewedDiff } from '@/git/reviewedDiff';

type Options = {
  diff: ReviewedDiff;
  codeVersion: () => number;
  onLoad: (diff: DiffResponse) => void;
  describe: () => Partial<DiffResponse>;
};

export function diffRoutes(options: Options): Router {
  const { diff, codeVersion, onLoad, describe } = options;
  const router = Router();

  router.get('/api/diff', async (req, res) => {
    const ignoreWhitespace = req.query.ignoreWhitespace === 'true';
    const version = codeVersion();
    let loaded: DiffResponse;
    try {
      loaded = await diff.load(ignoreWhitespace);
    } catch (error) {
      console.error('Error fetching diff:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to fetch diff',
      });
      return;
    }
    onLoad(loaded);

    const { selection } = diff;
    res.json({
      ...loaded,
      codeVersion: version,
      ignoreWhitespace,
      requestedBaseCommitish: loaded.requestedBaseCommitish ?? selection.baseCommitish,
      requestedTargetCommitish: loaded.requestedTargetCommitish ?? selection.targetCommitish,
      requestedBaseMode: loaded.requestedBaseMode ?? selection.baseMode,
      ...describe(),
    } satisfies DiffResponse);
  });

  return router;
}
