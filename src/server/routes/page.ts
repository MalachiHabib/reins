import { extname } from 'node:path';

import { type Response, Router } from 'express';

const PAGE_ARCHIVE = 'client.tar';

async function readPage(): Promise<Map<string, Buffer>> {
  const archive = Bun.embeddedFiles.find(({ name }) => name === PAGE_ARCHIVE);
  if (!archive) {
    return new Map();
  }
  const files = await new Bun.Archive(new Uint8Array(await archive.arrayBuffer())).files();
  const contents = [...files].map(
    async ([path, file]) =>
      [path.replace(/^\.\//, ''), Buffer.from(await file.arrayBuffer())] as const,
  );
  return new Map(await Promise.all(contents));
}

export function pageRoutes(): Router {
  const router = Router();
  let page: ReturnType<typeof readPage> | undefined;

  const sendFile = async (path: string, res: Response): Promise<void> => {
    page ??= readPage();
    const content = (await page).get(path);
    if (content) {
      res.type(extname(path)).send(content);
    } else {
      res.status(404).type('text').send(`This build of reins has no ${path}`);
    }
  };

  router.get(['/', '/r/:id'], (_req, res) => sendFile('index.html', res));
  router.get('/*path', (req, res) => sendFile(req.path.slice(1), res));

  return router;
}
