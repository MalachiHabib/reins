import { Command } from 'commander';
import { simpleGit, type SimpleGit } from 'simple-git';

import pkg from '@package.json' with { type: 'json' };
import { resolve } from 'node:path';

import open from 'open';

import type { CodeView } from '@/types/diff';
import type { ReviewOptions } from '@/types/reviews';
import { parseCodeView } from '@/utils/codeView';
import { validateDiffArguments } from '@/utils/commitish';
import { parseWidgetOptions } from '@/utils/widgets';

import {
  shouldReadStdin,
  findUntrackedFiles,
  markFilesIntentToAdd,
  promptUser,
  parseCommentJson,
  getGitRoot,
  readStdin,
} from '@/cli/utils';
import { createCommentCommand } from '@/cli/comment';
import { createCommitCommand } from '@/cli/commit';
import { createLookCommand } from '@/cli/look';
import { loadWidgetFiles } from '@/review/widgetFiles';
import { createWidgetCommand } from '@/cli/widget';
import { createCleanCommand } from '@/cli/clean';
import { createHubCommand } from '@/cli/hub';
import { createNoiseCommand } from '@/cli/noise';
import { attachTerminal, closeReview, openReview, reviewUrl } from '@/cli/reviewClient';
import { determineDiffMode, isSpecialArg, resolveDiffSelection } from '@/cli/selection';
import { createStopCommand } from '@/cli/stop';

type CliOptions = {
  open: boolean;
  comment: string[];
  widget: string[];
  widgetFile: string[];
  clean?: boolean;
  includeUntracked?: boolean;
  keepAlive?: boolean;
  background?: boolean;
  context?: number;
  mergeBase?: boolean;
  title?: string;
  description?: string;
  view?: string;
};

const program = new Command();

program
  .name('reins')
  .description(pkg.description)
  .version(pkg.version, '-v, --version', 'output the version number')
  .enablePositionalOptions()
  .addCommand(createCommentCommand())
  .addCommand(createCommitCommand())
  .addCommand(createLookCommand())
  .addCommand(createWidgetCommand())
  .addCommand(createHubCommand())
  .addCommand(createNoiseCommand())
  .addCommand(createStopCommand())
  .addCommand(createCleanCommand())
  .argument(
    '[commit-ish]',
    'Git commit, tag, branch, HEAD~n reference, or "working"/"staged"/"."',
    'HEAD',
  )
  .argument(
    '[compare-with]',
    'Optional: Compare with this commit/branch (shows diff between commit-ish and compare-with)',
  )
  .option('--no-open', 'do not automatically open browser')
  .option(
    '--comment <json>',
    'inject initial review comments (repeatable, accepts a JSON object or array; its shape is in `reins comment add --help`)',
    (value: string, previous: string[]) => [...previous, value],
    [],
  )
  .option(
    '--widget <json>',
    'attach a diagram to the review overview (repeatable, JSON {type, title?, source} or an array)',
    (value: string, previous: string[]) => [...previous, value],
    [],
  )
  .option(
    '--widget-file <path>',
    'attach diagrams from a file (repeatable, raw Mermaid .mmd/.mermaid, raw LikeC4 .c4/.likec4, a plan page .html, a markdown page .md, or widget JSON)',
    (value: string, previous: string[]) => [...previous, value],
    [],
  )
  .option('--clean', 'start with a clean slate by clearing all existing comments and widgets')
  .option('--include-untracked', 'automatically include untracked files in diff')
  .option('--keep-alive', 'keep the review open after you close its page')
  .option('--background', 'open the review, print its id and link as JSON, and return')
  .option('--context <lines>', 'number of context lines shown around each change', parseInt)
  .option(
    '--merge-base',
    'resolve the base revision with git merge-base before diffing (Git revision mode only)',
  )
  .option(
    '--view <view>',
    'open every file as "diff" (its changes) or "file" (the whole file, comments on any line)',
  )
  .option('--title <title>', 'custom browser tab title for this review session')
  .option('--description <text>', 'a short summary of the change, shown in the banner at the top')
  .action(async (commitish: string, compareWith: string | undefined, options: CliOptions) => {
    try {
      const { context } = options;
      if (context !== undefined && (!Number.isInteger(context) || context < 0)) {
        fail('--context must be a non-negative integer');
      }

      const { view: wantedView } = options;
      const view =
        wantedView === undefined
          ? undefined
          : readOption(() => parseCodeView(wantedView), 'Invalid --view value');
      const comments = readOption(
        () => options.comment.flatMap(parseCommentJson),
        'Invalid --comment value',
      );
      const widgets = readOption(() => {
        const parsed = parseWidgetOptions(options.widget);
        loadWidgetFiles(options.widgetFile);
        return parsed;
      }, 'Invalid --widget value');

      const isPiped = shouldReadStdin({
        commitish,
        hasPositionalArgs: program.args.length > 0,
      });
      const stdinDiff = isPiped ? await readStdinDiff(options, view) : undefined;

      const shared: ReviewOptions = {
        clearComments: options.clean,
        title: options.title,
        description: options.description,
        comments,
        widgets,
        widgetFiles: options.widgetFile.map((file) => resolve(file)),
        endsWithPage: !options.keepAlive && !options.background,
      };

      if (stdinDiff) {
        await launch({ ...shared, stdinDiff }, 'diff from stdin', options);
        return;
      }

      let repoPath = process.cwd();
      try {
        repoPath = getGitRoot();
      } catch {}

      const selection = resolveDiffSelection(commitish, compareWith, options.mergeBase);

      if (options.mergeBase && isSpecialArg(selection.baseCommitish)) {
        fail(
          `--merge-base requires a commit-ish base, but resolved base was "${selection.baseCommitish}"`,
        );
      }

      if (selection.targetCommitish === 'working' || selection.targetCommitish === '.') {
        const git = simpleGit(repoPath);
        if (!options.background || options.includeUntracked) {
          await handleUntrackedFiles(git, options.includeUntracked);
        }
      }

      const validation = validateDiffArguments(selection.targetCommitish, compareWith);
      if (!validation.valid) fail(validation.error ?? 'Invalid arguments');

      await launch(
        {
          ...shared,
          selection,
          contextLines: options.context,
          diffMode: determineDiffMode(selection, compareWith),
          repoPath,
          view,
        },
        selection.targetCommitish,
        options,
      );
    } catch (error) {
      fail(messageOf(error, 'Unknown error'));
    }
  });

void program.parseAsync();

function fail(message: string): never {
  console.error(`Error: ${message}`);
  process.exit(1);
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function readOption<T>(read: () => T, fallback: string): T {
  try {
    return read();
  } catch (error) {
    return fail(messageOf(error, fallback));
  }
}

async function readStdinDiff(options: CliOptions, view: CodeView | undefined): Promise<string> {
  if (options.context !== undefined) fail('--context option cannot be used with stdin diff');
  if (options.mergeBase) fail('--merge-base option cannot be used with stdin diff');
  if (view === 'file') {
    fail('--view file cannot be used with stdin diff (there are no files)');
  }
  const diff = await readStdin();
  if (!diff.trim()) fail('No diff content received from stdin');
  return diff;
}

async function launch(review: ReviewOptions, label: string, options: CliOptions): Promise<void> {
  const { id, isEmpty, warnings } = await openReview(review);
  const url = reviewUrl(id);
  for (const warning of warnings) console.error(`Warning: ${warning}`);

  if (options.background) {
    console.log(JSON.stringify({ review: id, url }));
    return;
  }

  console.log(`\n🚀 Review open on ${url}`);
  console.log(`📋 Reviewing: ${label}`);
  if (options.keepAlive) console.log('🔒 It stays open after you close its page');
  if (options.clean) console.log('🧹 Starting with a clean slate: its saved comments are cleared');

  if (isEmpty) {
    console.log('\n! \x1b[33mNo differences found, so the browser stays closed.\x1b[0m');
  } else if (options.open) {
    await open(url).catch(() => console.warn('Failed to open the browser'));
  }
  console.log('\nPress Ctrl+C to close the review');

  process.once('SIGINT', () => void closeReview(id).catch(() => process.exit(1)));
  const comments = await attachTerminal(id);
  if (comments.trim()) console.log(comments);
}

async function handleUntrackedFiles(git: SimpleGit, addAutomatically?: boolean): Promise<void> {
  const files = await findUntrackedFiles(git);
  if (files.length === 0) {
    return;
  }

  const shouldAdd = addAutomatically || (await promptUserToIncludeUntracked(files));

  if (shouldAdd) {
    await markFilesIntentToAdd(git, files);
    console.log('✅ Files added with --intent-to-add');
    const filesAsArgs = files.join(' ');
    console.log(`   💡 To undo this, run \`git reset -- ${filesAsArgs}\``);
  } else {
    console.log('i Untracked files will not be shown in diff');
  }
}

async function promptUserToIncludeUntracked(files: string[]): Promise<boolean> {
  console.log(`\n📝 Found ${files.length} untracked file(s):`);
  for (const file of files) {
    console.log(`    - ${file}`);
  }

  return promptUser(
    '\n❓ Would you like to include these untracked files in the diff review? (Y/n): ',
  );
}
