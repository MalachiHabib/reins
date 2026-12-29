import { simpleGit, type SimpleGit } from 'simple-git';
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { resolve, sep } from 'node:path';

import type { DiffChunk, DiffFile, DiffLine, DiffResponse, DiffSelection } from '@/types/diff';
import { shortHash, validateDiffArguments } from '@/utils/commitish';
import { getMergeBaseTargetRef, normalizeBaseMode } from '@/utils/diffSelection';

import { isGeneratedFile } from '@/git/generated-file-check';
import { DIFF_OUTPUT_ARGS } from '@/git/git';
import { repositoryRelativePath } from '@/git/repositoryPath';

export const splitGitPatch = (patch: string): string[] =>
  `\n${patch}`
    .split('\ndiff --git ')
    .slice(1)
    .map((block) => `diff --git ${block}`);

const ESCAPED_CHARACTERS = new Map([
  ['t', '\t'],
  ['n', '\n'],
  ['r', '\r'],
  ['b', '\b'],
  ['f', '\f'],
  ['v', '\v'],
  ['a', '\u0007'],
]);

function decodeEscapes(path: string): string {
  const parts = [...path.matchAll(/\\([0-7]{1,3})|\\(.)|[^\\]+|\\$/gsu)];
  const bytes = parts.map(([text, octal, escaped]) => {
    if (octal) return Buffer.from([parseInt(octal, 8)]);
    return Buffer.from(escaped ? (ESCAPED_CHARACTERS.get(escaped) ?? escaped) : text);
  });
  return Buffer.concat(bytes).toString('utf8');
}

function lineType(line: string): DiffLine['type'] {
  if (line.startsWith('+')) return 'add';
  return line.startsWith('-') ? 'delete' : 'normal';
}

function fileStatus(lines: string[], isRenamed: boolean): DiffFile['status'] {
  const has = (prefix: string) => lines.some((line) => line.startsWith(prefix));
  const pointsNowhere = (prefix: string) =>
    lines.find((line) => line.startsWith(prefix))?.includes('/dev/null');
  if (has('new file mode') || pointsNowhere('--- ')) return 'added';
  if (has('deleted file mode') || pointsNowhere('+++ ')) return 'deleted';
  return isRenamed ? 'renamed' : 'modified';
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

function hunkRange(line: string) {
  const match = HUNK.exec(line);
  if (!match) return undefined;
  const [oldStart, oldLines, newStart, newLines] = match
    .slice(1)
    .map((number?: string) => Number(number ?? 1));
  return { oldStart, oldLines, newStart, newLines };
}

function parseChunks(lines: string[]): DiffChunk[] {
  const chunks: DiffChunk[] = [];
  let oldLine = 0;
  let newLine = 0;
  let oldEnd = 0;
  let newEnd = 0;

  for (const line of lines) {
    const range = hunkRange(line);
    if (range) {
      chunks.push({ header: line, ...range, lines: [] });
      oldLine = range.oldStart;
      newLine = range.newStart;
      oldEnd = oldLine + range.oldLines;
      newEnd = newLine + range.newLines;
      continue;
    }
    const isInHunk = oldLine < oldEnd || newLine < newEnd;
    if (!isInHunk || !/^[-+ ]/.test(line)) continue;
    const type = lineType(line);
    chunks.at(-1)?.lines.push({
      type,
      content: line.slice(1),
      oldLineNumber: type === 'add' ? undefined : oldLine++,
      newLineNumber: type === 'delete' ? undefined : newLine++,
    });
  }
  return chunks;
}

function splitPlainPatch(patch: string): string[] {
  const lines = patch.split(/\r?\n/);
  const starts: number[] = [];
  let oldLeft = 0;
  let newLeft = 0;

  for (const [index, line] of lines.entries()) {
    const range = starts.length > 0 ? hunkRange(line) : undefined;
    if (range) {
      oldLeft = range.oldLines;
      newLeft = range.newLines;
    } else if (oldLeft > 0 || newLeft > 0) {
      if (/^[- ]/.test(line)) oldLeft--;
      if (/^[+ ]/.test(line)) newLeft--;
    } else if (line.startsWith('--- ') && lines[index + 1]?.startsWith('+++ ')) {
      starts.push(index);
    }
  }
  return starts.map((start, index) => lines.slice(start, starts[index + 1]).join('\n'));
}

function decodePath(rawPath: string, hasGitPrefix = true): string | undefined {
  const unquoted = rawPath.replace(/\t.*$/s, '').replace(/^"(.*)"$/s, '$1');
  const path = hasGitPrefix ? unquoted.replace(/^[abciw]\//, '') : unquoted;
  return path === '/dev/null' ? undefined : decodeEscapes(path);
}

function pathsInHeader(header: string): (string | undefined)[] {
  if (!header.startsWith('diff --git ')) return [];
  const raw = header.slice('diff --git '.length);
  const middle = (raw.length - 1) / 2;
  if (raw[middle] === ' ') {
    const oldPath = decodePath(raw.slice(0, middle));
    const newPath = decodePath(raw.slice(middle + 1));
    if (oldPath === newPath) return [oldPath, newPath];
  }
  const segments = raw.match(/(?:"(?:\\.|[^"\\])*"|\\.|[^ ])+/g) ?? [];
  return segments.length === 2 ? segments.map((segment) => decodePath(segment)) : [];
}

const WORKING_TREE_REFS = new Set(['working', '.']);
const GENERATED_HEADER_BYTES = 4 * 1024;
const GENERATED_HEADER_LINES = 20;
const ATTRIBUTE_PATHS_PER_CALL = 200;

function attributeSourceArgs(ref: string): string[] {
  if (WORKING_TREE_REFS.has(ref)) return [];
  return ref === 'staged' ? ['--cached'] : ['--source', ref];
}

function generatedPathsIn(attributes: string): string[] {
  const fields = attributes.split('\0');
  return fields.filter(
    (_, index) =>
      index % 3 === 0 && fields[index + 1] === 'linguist-generated' && fields[index + 2] === 'true',
  );
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Unknown error');

const PATH_ERRORS = new Set(['Invalid file path', 'File path outside repository']);

export class GitDiffParser {
  private readonly git: SimpleGit;
  private readonly repoPath: string;

  constructor(repoPath = process.cwd()) {
    this.repoPath = repoPath;
    this.git = simpleGit(repoPath);
  }

  private async resolveBaseCommitish(selection: DiffSelection): Promise<string> {
    if (normalizeBaseMode(selection.baseMode) !== 'merge-base') return selection.baseCommitish;
    const targetRef = getMergeBaseTargetRef(selection.targetCommitish);
    const mergeBase = await this.git.raw(['merge-base', targetRef, selection.baseCommitish]);
    return mergeBase.trim();
  }

  private async resolveRange(base: string, target: string) {
    if (target === 'working') {
      return {
        commit: 'Working Directory (unstaged changes)',
        baseCommitish: base,
        targetCommitish: target,
        attributesRef: target,
        args: ['--ours'],
      };
    }
    if (target === 'staged' || target === '.') {
      const baseHash = shortHash(await this.git.revparse([base]));
      const isStaged = target === 'staged';
      return {
        commit: `${baseHash} vs ${isStaged ? 'Staging Area (staged changes)' : 'Working Directory (all uncommitted changes)'}`,
        baseCommitish: baseHash,
        targetCommitish: target,
        attributesRef: target,
        args: isStaged ? ['--cached', base] : [base],
      };
    }
    const targetHash = await this.git.revparse([target]);
    const baseHash = await this.git.revparse([base]);
    return {
      commit: `${shortHash(baseHash)}...${shortHash(targetHash)}`,
      baseCommitish: shortHash(baseHash),
      targetCommitish: shortHash(targetHash),
      attributesRef: targetHash,
      args: [baseHash, targetHash],
    };
  }

  async parseDiff(
    selection: DiffSelection,
    ignoreWhitespace = false,
    contextLines?: number,
  ): Promise<DiffResponse> {
    const { targetCommitish, baseCommitish } = selection;
    const isMergeBase = normalizeBaseMode(selection.baseMode) === 'merge-base';

    try {
      const validation = validateDiffArguments(targetCommitish, baseCommitish);
      if (!validation.valid) throw new Error(validation.error);

      const base = await this.resolveBaseCommitish(selection);
      const { args, attributesRef, ...range } = await this.resolveRange(base, targetCommitish);
      const patch = await this.git.diff([
        ...args,
        ...(ignoreWhitespace ? ['-w'] : []),
        ...(contextLines === undefined ? [] : [`-U${contextLines}`]),
        ...DIFF_OUTPUT_ARGS,
      ]);
      const files = await this.markGitattributesGeneratedFiles(
        this.parseUnifiedDiff(patch),
        attributesRef,
      );

      return {
        ...range,
        files,
        isEmpty: files.length === 0,
        requestedBaseCommitish: baseCommitish,
        requestedTargetCommitish: targetCommitish,
        requestedBaseMode: isMergeBase ? 'merge-base' : undefined,
      };
    } catch (error) {
      throw new Error(
        `Failed to parse diff for ${targetCommitish} vs ${baseCommitish}: ${messageOf(error)}`,
        { cause: error },
      );
    }
  }

  private parseUnifiedDiff(patch: string): DiffFile[] {
    const blocks = splitGitPatch(patch);
    const files =
      blocks.length > 0
        ? blocks.map((block) => this.parseFileBlock(block))
        : splitPlainPatch(patch).map((block) => this.parseFileBlock(block, 'plain'));
    return files.filter((file) => file !== null);
  }

  private async getGitattributesGeneratedPaths(
    filepaths: string[],
    ref: string,
  ): Promise<Set<string>> {
    const generatedPaths: string[] = [];
    try {
      for (let i = 0; i < filepaths.length; i += ATTRIBUTE_PATHS_PER_CALL) {
        const attributes = await this.git.raw([
          'check-attr',
          '-z',
          ...attributeSourceArgs(ref),
          'linguist-generated',
          '--',
          ...filepaths.slice(i, i + ATTRIBUTE_PATHS_PER_CALL),
        ]);
        generatedPaths.push(...generatedPathsIn(attributes));
      }
      return new Set(generatedPaths);
    } catch {
      return new Set();
    }
  }

  private async markGitattributesGeneratedFiles(
    files: DiffFile[],
    ref: string,
  ): Promise<DiffFile[]> {
    const candidates = files.filter((file) => !file.isGenerated).map((file) => file.path);
    const generatedPaths = await this.getGitattributesGeneratedPaths(candidates, ref);

    return files.map((file) =>
      generatedPaths.has(file.path) ? { ...file, isGenerated: true } : file,
    );
  }

  private parseFileBlock(block: string, format: 'git' | 'plain' | null = 'git'): DiffFile | null {
    const lines = block.split('\n');
    const isPlain = format === 'plain';
    const pathAfter = (prefix: string, hasGitPrefix: boolean) => {
      const line = lines.find((text) => text.startsWith(prefix));
      return line && decodePath(line.slice(prefix.length), hasGitPrefix);
    };

    const [headerOldPath, headerNewPath] = pathsInHeader(lines[0]);
    const newPath = pathAfter('rename to ', false) ?? pathAfter('+++ ', !isPlain) ?? headerNewPath;
    const oldPath =
      pathAfter('rename from ', false) ?? pathAfter('--- ', !isPlain) ?? headerOldPath;
    const path = newPath ?? oldPath;
    if (!path) return null;

    const isRenamed = oldPath !== undefined && oldPath !== path;
    const status = fileStatus(lines, isRenamed && !isPlain);
    const chunks = parseChunks(lines);
    return {
      path,
      oldPath: status === 'renamed' ? oldPath : undefined,
      status,
      ...this.countLinesFromChunks(chunks),
      chunks,
      isGenerated: isGeneratedFile(path),
    };
  }

  private countLinesFromChunks(chunks: DiffChunk[]): { additions: number; deletions: number } {
    const count = (type: DiffLine['type']) =>
      chunks.flatMap((chunk) => chunk.lines).filter((line) => line.type === type).length;
    return { additions: count('add'), deletions: count('delete') };
  }

  async validateCommit(commitish: string): Promise<boolean> {
    try {
      if (WORKING_TREE_REFS.has(commitish) || commitish === 'staged') {
        await this.git.status();
        return true;
      }
      await this.git.show([commitish, '--name-only']);
      return true;
    } catch {
      return false;
    }
  }

  parseStdinDiff(diffContent: string): DiffResponse {
    const files = this.parseUnifiedDiff(diffContent);

    return {
      commit: 'stdin diff',
      files,
      isEmpty: files.length === 0,
    };
  }

  private readWorkingFile(filepath: string): Buffer {
    if (filepath.length === 0) throw new Error('Invalid file path');
    const root = `${realpathSync(resolve(this.repoPath))}${sep}`;
    const path = realpathSync(resolve(root, filepath.replaceAll('\\', '/')));
    if (!path.startsWith(root)) throw new Error('File path outside repository');
    return readFileSync(path);
  }

  private readCommittedFile(filepath: string, ref: string): Buffer {
    const checked = repositoryRelativePath(this.repoPath, filepath);
    if (!checked.ok) throw new Error(checked.error);
    const options = { cwd: this.repoPath, maxBuffer: 10 * 1024 * 1024, windowsHide: true };
    if (ref === 'staged') return execFileSync('git', ['show', `:${checked.path}`], options);

    const blobHash = execFileSync('git', ['rev-parse', `${ref}:${checked.path}`], {
      ...options,
      encoding: 'utf8',
    }).trim();
    return execFileSync('git', ['cat-file', 'blob', blobHash], options);
  }

  getBlobContent(filepath: string, ref: string): Promise<Buffer> {
    return new Promise((done) => done(this.readBlob(filepath, ref)));
  }

  private readBlob(filepath: string, ref: string): Buffer {
    try {
      return WORKING_TREE_REFS.has(ref)
        ? this.readWorkingFile(filepath)
        : this.readCommittedFile(filepath, ref);
    } catch (error) {
      const message = messageOf(error);
      if (/ENOBUFS|maxBuffer/.test(message)) {
        throw new Error(`Image file ${filepath} is too large to display (over 10MB limit)`, {
          cause: error,
        });
      }
      if (PATH_ERRORS.has(message)) throw error;
      throw new Error(`Failed to get blob content for ${filepath} at ${ref}: ${message}`, {
        cause: error,
      });
    }
  }

  async getLineCount(filepath: string, ref: string): Promise<number> {
    const buffer = await this.getBlobContent(filepath, ref);
    const newlines = buffer.reduce((count, byte) => (byte === 0x0a ? count + 1 : count), 0);
    return buffer.length === 0 || buffer.at(-1) === 0x0a ? newlines : newlines + 1;
  }

  async getGeneratedStatus(
    filepath: string,
    ref: string,
  ): Promise<{ isGenerated: boolean; source: 'path' | 'content' }> {
    if (isGeneratedFile(filepath)) {
      return { isGenerated: true, source: 'path' };
    }

    const gitattributesResult = await this.getGitattributesGeneratedPaths([filepath], ref);
    if (gitattributesResult.has(filepath)) {
      return { isGenerated: true, source: 'path' };
    }

    try {
      const header = (await this.getBlobContent(filepath, ref))
        .subarray(0, GENERATED_HEADER_BYTES)
        .toString('utf8')
        .split('\n')
        .slice(0, GENERATED_HEADER_LINES);
      return { isGenerated: isGeneratedFile(filepath, () => header), source: 'content' };
    } catch {
      return { isGenerated: false, source: 'path' };
    }
  }
}
