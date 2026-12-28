import { createHash } from 'node:crypto';
import { basename, resolve } from 'node:path';

import express, { type Router } from 'express';

import { FileWatcherService } from '@/git/file-watcher';
import { tryGit } from '@/git/git';
import { isWorkingTreeTarget, ReviewedDiff } from '@/git/reviewedDiff';
import { getAgentState } from '@/review/agentStatus';
import { parseComments } from '@/review/commentInput';
import { Review } from '@/review/review';
import { ReviewStore } from '@/review/reviewStore';
import { RoundChanges } from '@/review/roundChanges';
import { WidgetFiles } from '@/review/widgetFiles';
import type { ReviewOptions, ReviewState, ReviewSummary } from '@/types/reviews';
import { getDiffSelectionKey } from '@/utils/diffSelection';
import { CLI_HEADER } from '@/utils/reviewProtocol';

import { diffRoutes } from '@/server/routes/diff';
import { fileRoutes } from '@/server/routes/files';
import { reviewRoutes } from '@/server/routes/review';
import { widgetRoutes } from '@/server/routes/widgets';

export type ServedReview = {
  router: Router;
  isEmpty: boolean;
  warnings: string[];
  widgetFiles: WidgetFiles;
  summary: () => Omit<ReviewSummary, 'id' | 'startedAt'>;
  state: () => ReviewState;
  commentsText: () => string;
  close: () => Promise<void>;
};

const hashOf = (text: string) => createHash('sha256').update(text).digest('hex');

function branchLabel(repoPath: string, target: string): string {
  if (!isWorkingTreeTarget(target)) return target;
  return tryGit(repoPath, ['rev-parse', '--abbrev-ref', 'HEAD']) ?? target;
}

export async function openReview(
  options: ReviewOptions,
  hue: number,
  previousWidgets?: WidgetFiles,
): Promise<ServedReview> {
  const repoPath = resolve(options.repoPath ?? process.cwd());
  const diff = await ReviewedDiff.open(options, repoPath);
  const { isStdin, selection } = diff;
  const repositoryId = hashOf(repoPath);
  const repoName = isStdin ? undefined : basename(repoPath);
  const readBranch = () => (isStdin ? undefined : branchLabel(repoPath, selection.targetCommitish));

  const fileWatcher = new FileWatcherService();
  let codeVersion = 0;
  const onCodeChange = () => {
    codeVersion += 1;
  };
  const widgetFiles = WidgetFiles.forLaunch(options, previousWidgets);

  const comments = parseComments(options.comments ?? []);
  const store = isStdin ? undefined : new ReviewStore(repoPath);
  const key = getDiffSelectionKey(diff.resolvedSelection(diff.initial));
  if (options.clearComments) store?.clear(key);
  const review = new Review({
    store,
    key,
    repoPath,
    isWorkingTree: !isStdin && isWorkingTreeTarget(selection.targetCommitish),
    readDiagrams: () =>
      widgetFiles
        .read()
        .filter((widget) => widget.type === 'likec4' && widget.file)
        .map((widget) => ({ path: widget.file?.path ?? '', source: widget.source })),
    files: {
      isAttached: (path) => widgetFiles.isAttached(path),
      find: (path) => diff.findFile(path),
      countLines: (file, side) => diff.countLines(file, side),
    },
  });
  const { warnings } = await review.addAndCheck(comments);
  const changes = new RoundChanges({
    read: () => review.contents,
    store,
    repoPath,
    parser: diff.parser,
  });

  const router = express.Router();
  router.use(express.json());

  router.use((req, _res, next) => {
    const isWaiting = req.query.waiting !== undefined;
    if (req.get(CLI_HEADER) !== undefined && !isWaiting) review.agent.noteCall();
    next();
  });

  router.use(
    diffRoutes({
      diff,
      codeVersion: () => codeVersion,
      onLoad: (loaded) => review.moveTo(getDiffSelectionKey(diff.resolvedSelection(loaded))),
      describe: () => {
        const widgets = widgetFiles.read();
        return {
          clearComments: options.clearComments,
          repositoryId,
          title: options.title,
          description: options.description,
          view: options.view,
          repoName,
          branch: readBranch(),
          hue,
          widgets: widgets.length > 0 ? widgets : undefined,
        };
      },
    }),
  );
  router.use(fileRoutes({ diff, repoPath }));
  router.use(reviewRoutes({ review, changes, diff }));
  router.use(widgetRoutes(widgetFiles));

  const stopWatchingWidgets = widgetFiles.watch(onCodeChange);

  if (options.diffMode) {
    try {
      await fileWatcher.start(options.diffMode, repoPath, () => {
        diff.invalidate();
        onCodeChange();
      });
    } catch (error) {
      console.warn('⚠️  File watcher failed to start:', error);
      console.warn('   Continuing without file watching...');
    }
  }

  const branch = readBranch();

  return {
    router,
    isEmpty: diff.initial.isEmpty ?? false,
    warnings,
    widgetFiles,
    summary: () => {
      const submissions = review.submissions();
      return {
        repoName,
        branch,
        title: options.title,
        description: options.description,
        hue,
        threads: review.contents.comments.length,
        agent: getAgentState(submissions),
        workingSince: submissions.workingSince ?? undefined,
      };
    },
    state: () => ({ code: codeVersion, talk: review.version, agent: review.submissions() }),
    commentsText: () => review.commentsText(),
    close: async () => {
      stopWatchingWidgets();
      await fileWatcher.stop();
    },
  };
}
