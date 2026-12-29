import { type RequestHandler, type Response, Router } from 'express';

import { getFileExtension } from '@/utils/fileUtils';
import { lookAround } from '@/git/lookAround';
import { repositoryRelativePath } from '@/git/repositoryPath';
import type { ReviewedDiff } from '@/git/reviewedDiff';

const CONTENT_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  ico: 'image/x-icon',
  tiff: 'image/tiff',
  tif: 'image/tiff',
  avif: 'image/avif',
  heic: 'image/heic',
  heif: 'image/heif',
};

export function fileRoutes({ diff, repoPath }: { diff: ReviewedDiff; repoPath: string }): Router {
  const router = Router();

  const unlessStdin =
    (status: number, error: string): RequestHandler =>
    (_req, res, next) => {
      if (diff.isStdin) res.status(status).json({ error });
      else next();
    };

  const pathInRepository = (filepath: unknown, res: Response): string | undefined => {
    const checked = repositoryRelativePath(repoPath, filepath);
    if (checked.ok) return checked.path;
    res.status(400).json({ error: checked.error });
    return undefined;
  };

  router.get(
    /^\/api\/generated-status\/(.*)$/,
    unlessStdin(400, 'Generated status is not available for stdin diff'),
    async (req, res) => {
      const path = pathInRepository(req.params[0], res);
      if (!path) return;
      const ref = (req.query.ref as string) || diff.selection.targetCommitish || 'HEAD';
      try {
        res.json(await diff.generatedStatus(path, ref));
      } catch (error) {
        console.error('Error fetching generated status:', error);
        res.status(500).json({ error: 'Failed to get generated status' });
      }
    },
  );

  const lineCount = async (path: string, ref: unknown): Promise<number | undefined> =>
    ref ? diff.parser.getLineCount(path, ref as string).catch(() => 0) : undefined;

  router.get(
    /^\/api\/line-count\/(.*)$/,
    unlessStdin(404, 'Line count not available for stdin diff'),
    async (req, res) => {
      const { oldRef, newRef, oldPath: renamedFrom } = req.query;
      const path = pathInRepository(req.params[0], res);
      if (!path) return;
      const oldPath = renamedFrom ? pathInRepository(renamedFrom, res) : path;
      if (!oldPath) return;
      res.json({
        oldLineCount: await lineCount(oldPath, oldRef),
        newLineCount: await lineCount(path, newRef),
      });
    },
  );

  router.get(
    /^\/api\/blob\/(.*)$/,
    unlessStdin(404, 'Blob content not available for stdin diff'),
    async (req, res) => {
      const path = pathInRepository(req.params[0], res);
      if (!path) return;
      try {
        const blob = await diff.parser.getBlobContent(path, (req.query.ref as string) || 'HEAD');
        res.set({
          'Content-Type': CONTENT_TYPES[getFileExtension(path) ?? ''] || 'application/octet-stream',
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
          Expires: '0',
        });
        res.send(blob);
      } catch (error) {
        console.error('Error fetching blob:', error);
        res.status(404).json({ error: 'File not found' });
      }
    },
  );

  router.get('/api/look-around', async (req, res) => {
    const { file, line, name } = req.query;
    const path = repositoryRelativePath(repoPath, file);
    if (diff.isStdin || !path.ok) {
      res.status(400).json({ error: path.ok ? 'There is no code to look at' : path.error });
      return;
    }
    try {
      const around = await lookAround({
        repoPath,
        ref: diff.ref,
        read: (wanted) => diff.readFile(wanted),
        file: path.path,
        line: Number(line) || 1,
        name: typeof name === 'string' ? name : undefined,
      });
      res.json({
        ...around,
        code: (await diff.readFile(path.path))
          .split('\n')
          .slice(around.start - 1, around.end)
          .join('\n'),
      });
    } catch {
      res.status(404).json({ error: 'File not found' });
    }
  });

  return router;
}
