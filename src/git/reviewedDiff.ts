import type {
  DiffFile,
  DiffResponse,
  DiffSelection,
  DiffSide,
  GeneratedStatusResponse,
} from '@/types/diff';
import type { ReviewOptions } from '@/types/reviews';
import { createDiffSelection } from '@/utils/diffSelection';

import { GitDiffParser } from '@/git/git-diff';
import type { Worktree } from '@/git/worktree';

const GENERATED_STATUS_CACHE_TTL_MS = 60_000;
const WORKING_TREE_TARGETS = new Set(['working', 'staged', '.']);

export const isWorkingTreeTarget = (target: string): boolean => WORKING_TREE_TARGETS.has(target);

export class ReviewedDiff {
  readonly parser: GitDiffParser;
  readonly selection: DiffSelection;
  private diffs = new Map<boolean, DiffResponse>();
  private readonly generated = new Map<
    string,
    { value: GeneratedStatusResponse; expiresAt: number }
  >();

  constructor(
    private readonly options: Pick<ReviewOptions, 'selection' | 'contextLines'>,
    worktree: Worktree,
  ) {
    this.parser = new GitDiffParser(worktree);
    this.selection = options.selection;
  }

  async validate(): Promise<void> {
    const { targetCommitish } = this.selection;
    if (!(await this.parser.validateCommit(targetCommitish))) {
      throw new Error(`Invalid or non-existent commit: ${targetCommitish}`);
    }
  }

  async load(ignoreWhitespace: boolean): Promise<DiffResponse> {
    const { diffs } = this;
    const cached = diffs.get(ignoreWhitespace);
    if (cached) {
      return cached;
    }
    const diff = await this.parse(ignoreWhitespace);
    diffs.set(ignoreWhitespace, diff);
    this.generated.clear();
    return diff;
  }

  async findFile(path: string): Promise<DiffFile | undefined> {
    const find = ({ files }: DiffResponse) =>
      files.find((file) => file.path === path) ?? files.find((file) => file.oldPath === path);
    return find(await this.load(false)) ?? find(await this.parse());
  }

  async countLines(file: DiffFile, side: DiffSide): Promise<number | undefined> {
    const { baseCommitish, targetCommitish } = await this.load(false);
    const ref = side === 'old' ? baseCommitish : targetCommitish;
    if (!ref) {
      return undefined;
    }
    const path = side === 'old' ? (file.oldPath ?? file.path) : file.path;
    return this.parser.getLineCount(path, ref).catch(() => undefined);
  }

  invalidate(): void {
    this.diffs = new Map();
    this.generated.clear();
  }

  resolvedSelection(diff: DiffResponse): DiffSelection {
    const { selection } = this;
    return createDiffSelection(
      diff.baseCommitish ?? selection.baseCommitish,
      diff.targetCommitish ?? selection.targetCommitish,
      diff.requestedBaseMode ?? selection.baseMode,
    );
  }

  async generatedStatus(path: string, ref: string): Promise<GeneratedStatusResponse> {
    const key = `${ref}:${path}`;
    const now = Date.now();
    const cached = this.generated.get(key);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }
    const value = { path, ref, ...(await this.parser.getGeneratedStatus(path, ref)) };
    this.generated.set(key, { value, expiresAt: now + GENERATED_STATUS_CACHE_TTL_MS });
    return value;
  }

  private parse(ignoreWhitespace = false): Promise<DiffResponse> {
    return this.parser.parseDiff(this.selection, ignoreWhitespace, this.options.contextLines);
  }

  get ref(): string | undefined {
    const target = this.selection.targetCommitish;
    return isWorkingTreeTarget(target) ? undefined : target;
  }

  async readFile(file: string): Promise<string> {
    return (await this.parser.getBlobContent(file, this.ref ?? 'working')).toString('utf8');
  }
}
