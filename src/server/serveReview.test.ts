import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import type { Review } from '@/review/review';
import type { ReviewOptions } from '@/types/reviews';

import { serveTestReview } from '@/server/testReview';

const parserInstances = vi.hoisted(() => [] as any[]);

vi.mock('@/git/git-diff', () => {
  class GitDiffParserMock {
    constructor() {
      parserInstances.push(this);
    }

    validateCommit = vi.fn().mockResolvedValue(true);
    parseDiff = vi.fn().mockResolvedValue({
      targetCommit: 'abc123',
      baseCommit: 'def456',
      baseCommitish: 'def4567',
      targetCommitish: 'abc1234',
      requestedBaseCommitish: 'HEAD^',
      requestedTargetCommitish: 'HEAD',
      requestedBaseMode: undefined,
      targetMessage: 'Test commit',
      baseMessage: 'Previous commit',
      files: [
        {
          path: 'test.js',
          additions: 10,
          deletions: 5,
          chunks: [],
        },
      ],
      stats: { additions: 10, deletions: 5 },
      isEmpty: false,
    });
    getBlobContent = vi.fn().mockResolvedValue(Buffer.from('mock image data'));
    getLineCount = vi.fn().mockResolvedValue(42);
    getGeneratedStatus = vi.fn().mockResolvedValue({
      isGenerated: true,
      source: 'content',
    });
  }

  return { GitDiffParser: GitDiffParserMock };
});

describe('Server Integration Tests', () => {
  let servers: any[] = [];
  let repoPath: string;
  const serveReview = (options: ReviewOptions) => serveTestReview({ repoPath, ...options });
  let exitSpy: { mockRestore: () => void };

  beforeEach(async () => {
    repoPath = await fs.mkdtemp(join(tmpdir(), 'reins-serve-'));
    execFileSync('git', ['init', '-q', repoPath]);
    vi.stubEnv('REINS_CONFIG_DIR', join(repoPath, '.git', 'config-of-reins'));
    exitSpy = vi.spyOn(process, 'exit').mockImplementation(vi.fn() as any);
    parserInstances.length = 0;
  });

  afterEach(async () => {
    exitSpy.mockRestore();

    for (const server of servers) {
      if (server?.close) {
        await new Promise<void>((resolve) => {
          server.close(() => resolve());
        });
      }
    }
    servers = [];
    vi.unstubAllEnvs();
    await fs.rm(repoPath, { recursive: true, force: true });
  });

  describe('Server startup', () => {
    it('passes context lines to the initial diff load', async () => {
      const result = await serveReview({
        selection: { targetCommitish: 'HEAD', baseCommitish: 'HEAD^' },
        contextLines: 4,
      });
      servers.push(result.server);

      await fetch(`${result.url}/api/diff`);
      const parser = parserInstances.at(-1);
      expect(parser?.parseDiff).toHaveBeenCalledWith(
        { targetCommitish: 'HEAD', baseCommitish: 'HEAD^' },
        false,
        4,
      );
    });
  });

  describe('API endpoints', () => {
    let port: number;
    let review: Review;

    beforeEach(async () => {
      const result = await serveReview({
        selection: { targetCommitish: 'HEAD', baseCommitish: 'HEAD^' },
      });
      servers.push(result.server);
      ({ port, review } = result);
    });

    it('GET /api/diff returns diff data', async () => {
      const response = await fetch(`http://localhost:${port}/api/diff`);
      const data = await response.json();

      expect(response.ok).toBe(true);
      expect(data).toHaveProperty('targetCommit', 'abc123');
      expect(data).toHaveProperty('baseCommit', 'def456');
      expect(data).toHaveProperty('files');
      expect(data.files).toHaveLength(1);
      expect(data.files[0]).toHaveProperty('path', 'test.js');
      expect(data).toHaveProperty('ignoreWhitespace', false);
      expect(data).toHaveProperty('requestedBaseCommitish', 'HEAD^');
      expect(data).toHaveProperty('requestedTargetCommitish', 'HEAD');
    });

    it('GET /api/diff includes launch widgets', async () => {
      const widgets = [{ type: 'mermaid', title: 'Flow', source: 'graph LR; A-->B' }];
      const result = await serveReview({
        selection: { targetCommitish: 'HEAD', baseCommitish: 'HEAD^' },
        widgets,
      });
      servers.push(result.server);

      const launched = await (await fetch(`http://localhost:${result.port}/api/diff`)).json();
      expect(launched.widgets).toEqual(widgets);
    });

    it('GET /api/diff reads widget files again on each load', async () => {
      const dir = await fs.mkdtemp(join(tmpdir(), 'reins-widgets-'));
      const path = join(dir, 'flow.mmd');
      await fs.writeFile(path, 'graph LR; A-->B');
      const result = await serveReview({
        selection: { targetCommitish: 'HEAD', baseCommitish: 'HEAD^' },
        widgetFiles: [path],
      });
      servers.push(result.server);
      const widgetSource = async () =>
        (await (await fetch(`http://localhost:${result.port}/api/diff`)).json()).widgets[0].source;

      expect(await widgetSource()).toContain('A-->B');

      await fs.writeFile(path, 'graph LR; A-->C');
      expect(await widgetSource()).toContain('A-->C');

      await fs.rm(path);
      expect(await widgetSource()).toContain('A-->C');
    });

    it('attaches widget files to a running review, and adds none if one is invalid', async () => {
      const dir = await fs.mkdtemp(join(tmpdir(), 'reins-widgets-'));
      const path = join(dir, 'summary.md');
      await fs.writeFile(path, '# Summary');
      const url = `http://localhost:${port}`;
      const sources = async () =>
        ((await (await fetch(`${url}/api/diff`)).json()).widgets ?? []).map(
          (widget: { source: string }) => widget.source,
        );

      expect(() => review.attachWidgets([path, join(dir, 'nope.md')])).toThrow(
        'nope.md: file not found',
      );
      expect(await sources()).toEqual([]);

      review.attachWidgets([path]);
      review.attachWidgets([path]);
      expect(await sources()).toEqual(['# Summary']);
    });

    it('GET /api/diff returns a JSON 500 on parse failure and does not poison subsequent requests', async () => {
      const parser = parserInstances.at(-1);
      parser?.parseDiff.mockClear();
      parser?.parseDiff.mockRejectedValueOnce(
        new Error('Failed to parse diff for HEAD vs HEAD^: unknown revision'),
      );

      const errorResponse = await fetch(`http://localhost:${port}/api/diff?ignoreWhitespace=true`);
      expect(errorResponse.status).toBe(500);
      expect(errorResponse.headers.get('content-type')).toContain('application/json');
      const errorBody = await errorResponse.json();
      expect(typeof errorBody.error).toBe('string');

      const recoveredResponse = await fetch(
        `http://localhost:${port}/api/diff?ignoreWhitespace=true`,
      );
      expect(recoveredResponse.status).toBe(200);

      expect(parser?.parseDiff).toHaveBeenLastCalledWith(
        { targetCommitish: 'HEAD', baseCommitish: 'HEAD^' },
        true,
        undefined,
      );
    });

    it('GET /api/diff?ignoreWhitespace=true handles whitespace ignore', async () => {
      const response = await fetch(`http://localhost:${port}/api/diff?ignoreWhitespace=true`);
      const data = await response.json();

      expect(response.ok).toBe(true);
      expect(data).toHaveProperty('ignoreWhitespace', true);
    });

    it('GET /api/diff preserves context lines when ignoring whitespace', async () => {
      const result = await serveReview({
        selection: { targetCommitish: 'HEAD', baseCommitish: 'HEAD^' },
        contextLines: 2,
      });
      servers.push(result.server);

      const parser = parserInstances.at(-1);
      parser?.parseDiff.mockClear();

      const response = await fetch(
        `http://localhost:${result.port}/api/diff?ignoreWhitespace=true`,
      );

      expect(response.ok).toBe(true);
      expect(parser?.parseDiff).toHaveBeenCalledWith(
        { targetCommitish: 'HEAD', baseCommitish: 'HEAD^' },
        true,
        2,
      );
    });

    it('GET /api/diff passes baseMode through to the parser', async () => {
      const result = await serveReview({
        selection: {
          targetCommitish: '.',
          baseCommitish: 'origin/main',
          baseMode: 'merge-base',
        },
      });
      servers.push(result.server);
      const parser = parserInstances.at(-1);
      parser?.parseDiff.mockClear();
      parser?.parseDiff.mockResolvedValueOnce({
        targetCommit: 'abc123',
        baseCommit: 'def456',
        baseCommitish: 'fedcba9',
        targetCommitish: '.',
        requestedBaseCommitish: 'origin/main',
        requestedTargetCommitish: '.',
        requestedBaseMode: 'merge-base',
        files: [],
        isEmpty: true,
      });

      const response = await fetch(
        `http://localhost:${result.port}/api/diff?ignoreWhitespace=true`,
      );
      const data = await response.json();

      expect(response.ok).toBe(true);
      expect(parser?.parseDiff).toHaveBeenCalledWith(
        {
          targetCommitish: '.',
          baseCommitish: 'origin/main',
          baseMode: 'merge-base',
        },
        true,
        undefined,
      );
      expect(data.requestedBaseMode).toBe('merge-base');
      expect(data.baseCommitish).toBe('fedcba9');
      expect(data.requestedBaseCommitish).toBe('origin/main');
    });

    it('GET /api/diff caches the diff with and without whitespace changes', async () => {
      const parser = parserInstances.at(-1);
      parser?.parseDiff.mockClear();

      for (const query of ['', '?ignoreWhitespace=true', '', '?ignoreWhitespace=true']) {
        const response = await fetch(`http://localhost:${port}/api/diff${query}`);
        expect(response.ok).toBe(true);
      }

      expect(parser?.parseDiff).toHaveBeenCalledTimes(2);
      expect(parser?.parseDiff).toHaveBeenCalledWith(
        { targetCommitish: 'HEAD', baseCommitish: 'HEAD^' },
        true,
        undefined,
      );
    });

    it('GET /api/generated-status/* returns generated status', async () => {
      const response = await fetch(
        `http://localhost:${port}/api/generated-status/src/query.ts?ref=HEAD`,
      );
      const data = await response.json();

      expect(response.ok).toBe(true);
      expect(data).toEqual({
        path: 'src/query.ts',
        ref: 'HEAD',
        isGenerated: true,
        source: 'content',
      });
    });

    it('GET /api/generated-status/* rejects paths outside repository', async () => {
      const response = await fetch(
        `http://localhost:${port}/api/generated-status/%2Ftmp%2Foutside.txt?ref=HEAD`,
      );
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data).toHaveProperty('error', 'File path outside repository');
    });

    it('GET /api/generated-status/* rejects parent traversal paths', async () => {
      const response = await fetch(
        `http://localhost:${port}/api/generated-status/..%2Foutside.txt?ref=HEAD`,
      );
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data).toHaveProperty('error', 'File path outside repository');
    });

    it('replaces the hidden globs, and refuses anything else', async () => {
      const hide = (globs: unknown) =>
        fetch(`http://localhost:${port}/api/hidden`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ globs }),
        });

      const hidden = await hide(['**/*.lock', ' src/gen/** ']);
      expect(await hidden.json()).toMatchObject({ hiddenGlobs: ['**/*.lock', 'src/gen/**'] });
      expect((await hide(['ok', 3])).status).toBe(400);
      expect(await (await hide([])).json()).toMatchObject({ hiddenGlobs: [] });
    });
  });

  describe('Line count API', () => {
    let port: number;

    beforeEach(async () => {
      const result = await serveReview({
        selection: { targetCommitish: 'HEAD', baseCommitish: 'HEAD^' },
      });
      servers.push(result.server);
      port = result.port;
    });

    it('returns line counts for repository files', async () => {
      const response = await fetch(
        `http://localhost:${port}/api/line-count/src%2Findex.ts?oldRef=HEAD~1&newRef=HEAD`,
      );
      const data = await response.json();

      expect(response.ok).toBe(true);
      expect(data).toEqual({
        oldLineCount: 42,
        newLineCount: 42,
      });
    });

    it('rejects paths outside repository', async () => {
      const response = await fetch(`http://localhost:${port}/api/line-count/..%2Foutside.txt`);
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data).toHaveProperty('error', 'File path outside repository');
    });

    it('rejects oldPath values outside repository', async () => {
      const response = await fetch(
        `http://localhost:${port}/api/line-count/src%2Findex.ts?oldRef=HEAD~1&oldPath=..%2Foutside.txt`,
      );
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data).toHaveProperty('error', 'File path outside repository');
    });
  });

  describe('Blob API endpoints', () => {
    let port: number;

    beforeEach(async () => {
      const result = await serveReview({
        selection: { targetCommitish: 'HEAD', baseCommitish: 'HEAD^' },
      });
      servers.push(result.server);
      port = result.port;
    });

    it('GET /api/blob/* returns file content for images', async () => {
      const response = await fetch(`http://localhost:${port}/api/blob/image.jpg?ref=HEAD`);

      expect(response.ok).toBe(true);
      expect(response.headers.get('Content-Type')).toBe('image/jpeg');
      expect(response.headers.get('Cache-Control')).toBe('no-cache, no-store, must-revalidate');
      expect(response.headers.get('Pragma')).toBe('no-cache');
      expect(response.headers.get('Expires')).toBe('0');

      const buffer = await response.arrayBuffer();
      expect(buffer.byteLength).toBeGreaterThan(0);
    });

    it('sets correct content type for different image formats', async () => {
      const testCases = [
        { filename: 'photo.jpg', expectedType: 'image/jpeg' },
        { filename: 'photo.jpeg', expectedType: 'image/jpeg' },
        { filename: 'logo.png', expectedType: 'image/png' },
        { filename: 'animation.gif', expectedType: 'image/gif' },
        { filename: 'bitmap.bmp', expectedType: 'image/bmp' },
        { filename: 'vector.svg', expectedType: 'image/svg+xml' },
        { filename: 'modern.webp', expectedType: 'image/webp' },
        { filename: 'favicon.ico', expectedType: 'image/x-icon' },
        { filename: 'photo.tiff', expectedType: 'image/tiff' },
        { filename: 'photo.tif', expectedType: 'image/tiff' },
        { filename: 'modern.avif', expectedType: 'image/avif' },
        { filename: 'mobile.heic', expectedType: 'image/heic' },
        { filename: 'camera.heif', expectedType: 'image/heif' },
      ];

      for (const { filename, expectedType } of testCases) {
        const response = await fetch(`http://localhost:${port}/api/blob/${filename}?ref=HEAD`);
        expect(response.headers.get('Content-Type')).toBe(expectedType);
      }
    });

    it('rejects paths outside repository', async () => {
      const response = await fetch(`http://localhost:${port}/api/blob/..%2Foutside.txt?ref=HEAD`);
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data).toHaveProperty('error', 'File path outside repository');
    });
  });

  describe('Clear Comments functionality', () => {
    it('includes clearComments flag in diff response when provided', async () => {
      const { port, server } = await serveReview({
        selection: { targetCommitish: 'HEAD', baseCommitish: 'HEAD^' },
        clearComments: true,
      });
      servers.push(server);

      const response = await fetch(`http://localhost:${port}/api/diff`);
      const data = await response.json();

      expect(response.ok).toBe(true);
      expect(data.clearComments).toBe(true);
    });
  });
});
