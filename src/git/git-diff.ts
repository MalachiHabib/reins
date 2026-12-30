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

const WORKING_TREE_REFS = new Set(['working', '.']);
const GENERATED_HEADER_BYTES = 4 * 1024;
const GENERATED_HEADER_LINES = 20;
const ATTRIBUTE_PATHS_PER_CALL = 200;
const MAX_BLOB_BYTES = 10 * 1024 * 1024;
const NEWLINE_BYTE = 0x0a;

const PATH_ERRORS = new Set(['Invalid file path', 'File path outside repository']);
const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
const ESCAPED_CHARACTERS = new Map([
  ['t', '\t'],
  ['n', '\n'],
  ['r', '\r'],
  ['b', '\b'],
  ['f', '\f'],
  ['v', '\v'],
  ['a', '\u0007'],
]);

type HunkRange = { oldStart: number; oldLines: number; newStart: number; newLines: number };

type ComparedRange = {
  commit: string;
  baseCommitish: string;
  targetCommitish: string;
  attributesRef: string;
  args: string[];
};

export class GitDiffParser {
  private readonly git: SimpleGit;
  private readonly repoPath: string;

  constructor(repoPath = process.cwd()) {
    this.repoPath = repoPath;
    this.git = simpleGit(repoPath);
  }

  private async resolveBaseCommitish(selection: DiffSelection): Promise<string> {
    if (normalizeBaseMode(selection.baseMode) !== 'merge-base') {
      return selection.baseCommitish;
    }
    const targetRef = getMergeBaseTargetRef(selection.targetCommitish);
    const mergeBase = await this.git.raw(['merge-base', targetRef, selection.baseCommitish]);
    return mergeBase.trim();
  }

  private async resolveRange(base: string, target: string): Promise<ComparedRange> {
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
      return this.resolveUncommittedRange(base, target);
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

  private async resolveUncommittedRange(
    base: string,
    target: 'staged' | '.',
  ): Promise<ComparedRange> {
    const baseHash = shortHash(await this.git.revparse([base]));
    const range = { baseCommitish: baseHash, targetCommitish: target, attributesRef: target };
    if (target === 'staged') {
      return {
        ...range,
        commit: `${baseHash} vs Staging Area (staged changes)`,
        args: ['--cached', base],
      };
    }
    return {
      ...range,
      commit: `${baseHash} vs Working Directory (all uncommitted changes)`,
      args: [base],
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
      if (!validation.valid) {
        throw new Error(validation.error);
      }

      const base = await this.resolveBaseCommitish(selection);
      const range = await this.resolveRange(base, targetCommitish);
      const args = [...range.args];
      if (ignoreWhitespace) {
        args.push('-w');
      }
      if (contextLines !== undefined) {
        args.push(`-U${contextLines}`);
      }

      const patch = await this.git.diff([...args, ...DIFF_OUTPUT_ARGS]);
      const parsed = this.parseUnifiedDiff(patch);
      const files = await this.markGitattributesGeneratedFiles(parsed, range.attributesRef);

      return {
        baseCommitish: range.baseCommitish,
        targetCommitish: range.targetCommitish,
        commit: range.commit,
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
    const gitBlocks = splitGitPatch(patch);
    if (gitBlocks.length > 0) {
      return gitBlocks.map((block) => this.parseFileBlock(block)).filter((file) => file !== null);
    }
    return splitPlainPatch(patch)
      .map((block) => this.parseFileBlock(block, 'plain'))
      .filter((file) => file !== null);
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

    return files.map((file) => {
      if (generatedPaths.has(file.path)) {
        return { ...file, isGenerated: true };
      }
      return file;
    });
  }

  private parseFileBlock(block: string, format: 'git' | 'plain' | null = 'git'): DiffFile | null {
    const lines = block.split('\n');
    const isPlain = format === 'plain';

    function pathAfter(prefix: string, hasGitPrefix: boolean): string | undefined {
      const line = lines.find((text) => text.startsWith(prefix));
      if (line === undefined) {
        return undefined;
      }
      return decodePath(line.slice(prefix.length), hasGitPrefix);
    }

    const header = pathsInHeader(lines[0]);
    const newPath = pathAfter('rename to ', false) ?? pathAfter('+++ ', !isPlain) ?? header.newPath;
    const oldPath =
      pathAfter('rename from ', false) ?? pathAfter('--- ', !isPlain) ?? header.oldPath;
    const path = newPath ?? oldPath;
    if (!path) {
      return null;
    }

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
    return { additions: countLines(chunks, 'add'), deletions: countLines(chunks, 'delete') };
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
    if (filepath.length === 0) {
      throw new Error('Invalid file path');
    }
    const root = `${realpathSync(resolve(this.repoPath))}${sep}`;
    const path = realpathSync(resolve(root, filepath.replaceAll('\\', '/')));
    if (!path.startsWith(root)) {
      throw new Error('File path outside repository');
    }
    return readFileSync(path);
  }

  private readCommittedFile(filepath: string, ref: string): Buffer {
    const checked = repositoryRelativePath(this.repoPath, filepath);
    if (!checked.ok) {
      throw new Error(checked.error);
    }
    const options = { cwd: this.repoPath, maxBuffer: MAX_BLOB_BYTES, windowsHide: true };
    if (ref === 'staged') {
      return execFileSync('git', ['show', `:${checked.path}`], options);
    }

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
      if (WORKING_TREE_REFS.has(ref)) {
        return this.readWorkingFile(filepath);
      }
      return this.readCommittedFile(filepath, ref);
    } catch (error) {
      const message = messageOf(error);
      if (/ENOBUFS|maxBuffer/.test(message)) {
        throw new Error(`Image file ${filepath} is too large to display (over 10MB limit)`, {
          cause: error,
        });
      }
      if (PATH_ERRORS.has(message)) {
        throw error;
      }
      throw new Error(`Failed to get blob content for ${filepath} at ${ref}: ${message}`, {
        cause: error,
      });
    }
  }

  async getLineCount(filepath: string, ref: string): Promise<number> {
    const buffer = await this.getBlobContent(filepath, ref);
    const newlines = buffer.filter((byte) => byte === NEWLINE_BYTE).length;
    const hasUnfinishedLine = buffer.length > 0 && buffer.at(-1) !== NEWLINE_BYTE;
    if (hasUnfinishedLine) {
      return newlines + 1;
    }
    return newlines;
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
      const content = await this.getBlobContent(filepath, ref);
      const header = content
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

export function splitGitPatch(patch: string): string[] {
  return `\n${patch}`
    .split('\ndiff --git ')
    .slice(1)
    .map((block) => `diff --git ${block}`);
}

function splitPlainPatch(patch: string): string[] {
  const lines = patch.split(/\r?\n/);
  const starts: number[] = [];
  let oldLeft = 0;
  let newLeft = 0;

  lines.forEach((line, index) => {
    const range = hunkRange(line);
    if (range !== null && starts.length > 0) {
      oldLeft = range.oldLines;
      newLeft = range.newLines;
      return;
    }

    const isInHunk = oldLeft > 0 || newLeft > 0;
    if (isInHunk) {
      if (/^[- ]/.test(line)) {
        oldLeft--;
      }
      if (/^[+ ]/.test(line)) {
        newLeft--;
      }
      return;
    }

    const nextLine = lines[index + 1] || '';
    if (line.startsWith('--- ') && nextLine.startsWith('+++ ')) {
      starts.push(index);
    }
  });
  return starts.map((start, index) => lines.slice(start, starts[index + 1]).join('\n'));
}

function fileStatus(lines: string[], isRenamed: boolean): DiffFile['status'] {
  function hasLine(prefix: string): boolean {
    return lines.some((line) => line.startsWith(prefix));
  }

  function isNowhere(prefix: string): boolean {
    const line = lines.find((text) => text.startsWith(prefix));
    return line !== undefined && line.includes('/dev/null');
  }

  if (hasLine('new file mode') || isNowhere('--- ')) {
    return 'added';
  }
  if (hasLine('deleted file mode') || isNowhere('+++ ')) {
    return 'deleted';
  }
  if (isRenamed) {
    return 'renamed';
  }
  return 'modified';
}

function parseChunks(lines: string[]): DiffChunk[] {
  const chunks: DiffChunk[] = [];
  let oldLine = 0;
  let newLine = 0;
  let oldEnd = 0;
  let newEnd = 0;

  lines.forEach((line) => {
    const range = hunkRange(line);
    if (range !== null) {
      chunks.push({ header: line, ...range, lines: [] });
      oldLine = range.oldStart;
      newLine = range.newStart;
      oldEnd = oldLine + range.oldLines;
      newEnd = newLine + range.newLines;
      return;
    }

    const chunk = chunks.at(-1);
    const isInHunk = oldLine < oldEnd || newLine < newEnd;
    if (chunk === undefined || !isInHunk) {
      return;
    }

    const content = line.slice(1);
    if (line.startsWith('+')) {
      chunk.lines.push({ type: 'add', content, newLineNumber: newLine });
      newLine++;
    } else if (line.startsWith('-')) {
      chunk.lines.push({ type: 'delete', content, oldLineNumber: oldLine });
      oldLine++;
    } else if (line.startsWith(' ')) {
      chunk.lines.push({
        type: 'normal',
        content,
        oldLineNumber: oldLine,
        newLineNumber: newLine,
      });
      oldLine++;
      newLine++;
    }
  });
  return chunks;
}

function hunkRange(line: string): HunkRange | null {
  const match = HUNK.exec(line);
  if (match === null) {
    return null;
  }
  return {
    oldStart: Number(match[1]),
    oldLines: Number(match[2] ?? 1),
    newStart: Number(match[3]),
    newLines: Number(match[4] ?? 1),
  };
}

function countLines(chunks: DiffChunk[], type: DiffLine['type']): number {
  const lines = chunks.flatMap((chunk) => chunk.lines);
  return lines.filter((line) => line.type === type).length;
}

type HeaderPaths = { oldPath?: string; newPath?: string };

function pathsInHeader(header: string): HeaderPaths {
  if (!header.startsWith('diff --git ')) {
    return {};
  }

  const raw = header.slice('diff --git '.length);
  const middle = (raw.length - 1) / 2;
  if (raw[middle] === ' ') {
    const oldPath = decodePath(raw.slice(0, middle));
    const newPath = decodePath(raw.slice(middle + 1));
    if (oldPath === newPath) {
      return { oldPath, newPath };
    }
  }

  const segments = raw.match(/(?:"(?:\\.|[^"\\])*"|\\.|[^ ])+/g) ?? [];
  if (segments.length !== 2) {
    return {};
  }
  return { oldPath: decodePath(segments[0]), newPath: decodePath(segments[1]) };
}

function decodePath(rawPath: string, hasGitPrefix = true): string | undefined {
  const unquoted = rawPath.replace(/\t.*$/s, '').replace(/^"(.*)"$/s, '$1');
  const path = hasGitPrefix ? unquoted.replace(/^[abciw]\//, '') : unquoted;
  if (path === '/dev/null') {
    return undefined;
  }
  return decodeEscapes(path);
}

function decodeEscapes(path: string): string {
  const parts = [...path.matchAll(/\\([0-7]{1,3})|\\(.)|[^\\]+|\\$/gsu)];
  const bytes = parts.map(([text, octal, escaped]) => {
    if (octal) {
      return Buffer.from([parseInt(octal, 8)]);
    }
    if (escaped) {
      return Buffer.from(ESCAPED_CHARACTERS.get(escaped) ?? escaped);
    }
    return Buffer.from(text);
  });
  return Buffer.concat(bytes).toString('utf8');
}

function attributeSourceArgs(ref: string): string[] {
  if (WORKING_TREE_REFS.has(ref)) {
    return [];
  }
  if (ref === 'staged') {
    return ['--cached'];
  }
  return ['--source', ref];
}

function generatedPathsIn(attributes: string): string[] {
  const fields = attributes.split('\0');
  return fields.filter(
    (_, index) =>
      index % 3 === 0 && fields[index + 1] === 'linguist-generated' && fields[index + 2] === 'true',
  );
}

function messageOf(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return 'Unknown error';
}
