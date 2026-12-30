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

type FileRoutesOptions = { diff: ReviewedDiff; repoPath: string };

export function fileRoutes({ diff, repoPath }: FileRoutesOptions): Router {
  const router = Router();

  function unlessStdin(status: number, error: string): RequestHandler {
    return (_req, res, next) => {
      if (diff.isStdin) {
        res.status(status).json({ error });
      } else {
        next();
      }
    };
  }

  function pathInRepository(filepath: unknown, res: Response): string | undefined {
    const checked = repositoryRelativePath(repoPath, filepath);
    if (checked.ok) {
      return checked.path;
    }
    res.status(400).json({ error: checked.error });
    return undefined;
  }

  router.get(
    /^\/api\/generated-status\/(.*)$/,
    unlessStdin(400, 'Generated status is not available for stdin diff'),
    async (req, res) => {
      const path = pathInRepository(req.params[0], res);
      if (!path) {
        return;
      }

      const ref = (req.query.ref as string) || diff.selection.targetCommitish || 'HEAD';
      try {
        res.json(await diff.generatedStatus(path, ref));
      } catch (error) {
        console.error('Error fetching generated status:', error);
        res.status(500).json({ error: 'Failed to get generated status' });
      }
    },
  );

  async function lineCount(path: string, ref: unknown): Promise<number | undefined> {
    if (!ref) {
      return undefined;
    }
    return diff.parser.getLineCount(path, ref as string).catch(() => 0);
  }

  router.get(
    /^\/api\/line-count\/(.*)$/,
    unlessStdin(404, 'Line count not available for stdin diff'),
    async (req, res) => {
      const path = pathInRepository(req.params[0], res);
      if (!path) {
        return;
      }
      const oldPath = req.query.oldPath ? pathInRepository(req.query.oldPath, res) : path;
      if (!oldPath) {
        return;
      }

      res.json({
        oldLineCount: await lineCount(oldPath, req.query.oldRef),
        newLineCount: await lineCount(path, req.query.newRef),
      });
    },
  );

  router.get(
    /^\/api\/blob\/(.*)$/,
    unlessStdin(404, 'Blob content not available for stdin diff'),
    async (req, res) => {
      const path = pathInRepository(req.params[0], res);
      if (!path) {
        return;
      }
      try {
        const ref = (req.query.ref as string) || 'HEAD';
        const blob = await diff.parser.getBlobContent(path, ref);
        res.set({
          'Content-Type': contentTypeOf(path),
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
    if (!path.ok) {
      res.status(400).json({ error: path.error });
      return;
    }
    if (diff.isStdin) {
      res.status(400).json({ error: 'There is no code to look at' });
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
      const text = await diff.readFile(path.path);
      const code = text
        .split('\n')
        .slice(around.start - 1, around.end)
        .join('\n');
      res.json({ ...around, code });
    } catch {
      res.status(404).json({ error: 'File not found' });
    }
  });

  return router;
}

function contentTypeOf(path: string): string {
  const extension = getFileExtension(path) || '';
  return CONTENT_TYPES[extension] || 'application/octet-stream';
}
