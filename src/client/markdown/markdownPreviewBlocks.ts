import type { MergedChunk } from '@/client/diff/useExpandedLines';

export type PreviewBlockType = 'add' | 'delete' | 'change' | 'context';

export type PreviewBlock = {
  type: PreviewBlockType;
  lines: string[];
};

type PreviewLineEntry = {
  type: PreviewBlockType;
  content: string;
};

type MarkdownRenderBlock = {
  kind: 'markdown';
  type: PreviewBlockType;
  lines: string[];
};

type FencedCodeRenderBlock = {
  kind: 'fenced-code';
  lines: PreviewLineEntry[];
};

type PreviewRenderBlock = MarkdownRenderBlock | FencedCodeRenderBlock;

type FenceInfo = {
  marker: '`' | '~';
  length: number;
  raw: string;
};

const appendBlockLine = (blocks: PreviewBlock[], type: PreviewBlockType, line: string) => {
  const last = blocks.at(-1);
  if (last && last.type === type) {
    last.lines.push(line);
    return;
  }
  blocks.push({ type, lines: [line] });
};

const flushDeleteLines = (blocks: PreviewBlock[], pendingDeletes: string[]) => {
  pendingDeletes.forEach((line) => appendBlockLine(blocks, 'delete', line));
  pendingDeletes.length = 0;
};

export const buildPreviewBlocks = (chunks: MergedChunk[]): PreviewBlock[] => {
  const blocks: PreviewBlock[] = [];
  const pendingDeletes: string[] = [];
  let inChange = false;

  chunks.forEach((chunk) => {
    chunk.lines.forEach((line) => {
      if (line.type === 'delete') {
        pendingDeletes.push(line.content);
        return;
      }

      if (line.type === 'add') {
        if (pendingDeletes.length > 0) {
          flushDeleteLines(blocks, pendingDeletes);
          inChange = true;
        }
        appendBlockLine(blocks, inChange ? 'change' : 'add', line.content);
        return;
      }

      flushDeleteLines(blocks, pendingDeletes);
      inChange = false;
      appendBlockLine(blocks, 'context', line.content);
    });

    flushDeleteLines(blocks, pendingDeletes);
    inChange = false;
  });

  return blocks;
};

const stripCarriageReturn = (line: string) => line.replace(/\r$/, '');

export const stripFrontmatterBlocks = (
  blocks: PreviewBlock[],
  baseLines: string[],
  targetLines: string[],
): PreviewBlock[] => {
  if (baseLines.length === 0 && targetLines.length === 0) {
    return blocks;
  }

  let baseIndex = 0;
  let targetIndex = 0;
  let stripping = true;

  const consume = (type: PreviewBlockType, line: string): boolean => {
    const inBase = baseLines[baseIndex] === line;
    const inTarget = targetLines[targetIndex] === line;
    const isMatch = {
      delete: inBase,
      add: inTarget,
      change: inTarget,
      context: (baseLines.length === 0 || inBase) && (targetLines.length === 0 || inTarget),
    }[type];
    if (!isMatch) return false;
    if (inBase && (type === 'delete' || type === 'context')) baseIndex += 1;
    if (inTarget && type !== 'delete') targetIndex += 1;
    return true;
  };

  const isKept = (type: PreviewBlockType, rawLine: string): boolean => {
    if (!stripping) return true;
    if (!consume(type, stripCarriageReturn(rawLine))) {
      stripping = false;
      return true;
    }
    stripping = baseIndex < baseLines.length || targetIndex < targetLines.length;
    return false;
  };

  const result: PreviewBlock[] = [];
  for (const block of blocks) {
    if (!stripping) {
      result.push(block);
      continue;
    }
    const lines = block.lines.filter((line) => isKept(block.type, line));
    if (lines.length > 0) result.push({ type: block.type, lines });
  }
  return result;
};

const isReferenceDefinitionLine = (line: string) => /^\s*\[[^\]]+\]:\s+\S+/.test(line);

const isFootnoteDefinitionLine = (line: string) => /^\s*\[\^[^\]]+\]:\s+/.test(line);

const isHtmlCommentLine = (line: string) => {
  const trimmedLine = line.trim();
  return (
    trimmedLine.length >= '<!---->'.length &&
    trimmedLine.startsWith('<!--') &&
    trimmedLine.endsWith('-->')
  );
};

const isNonRenderableLine = (line: string) =>
  line.trim() === '' ||
  isReferenceDefinitionLine(line) ||
  isFootnoteDefinitionLine(line) ||
  isHtmlCommentLine(line);

export const isPlainPreviewBlock = (lines: string[]) => lines.every(isNonRenderableLine);

const parseFenceStart = (line: string): FenceInfo | null => {
  const match = line.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/);
  if (!match) return null;

  const marker = match[1];
  if (!marker) return null;

  return {
    marker: marker[0] as '`' | '~',
    length: marker.length,
    raw: line,
  };
};

const isFenceEnd = (line: string, fence: FenceInfo) => {
  const match = line.match(/^\s{0,3}(`{3,}|~{3,})\s*$/);
  if (!match?.[1]) return false;

  return match[1][0] === fence.marker && match[1].length >= fence.length;
};

export const buildRenderBlocks = (blocks: PreviewBlock[]): PreviewRenderBlock[] => {
  const renderBlocks: PreviewRenderBlock[] = [];
  let currentMarkdownBlock: MarkdownRenderBlock | null = null;
  let currentFence: { fence: FenceInfo; lines: PreviewLineEntry[] } | null = null;

  const flushMarkdownBlock = () => {
    if (!currentMarkdownBlock) return;
    renderBlocks.push(currentMarkdownBlock);
    currentMarkdownBlock = null;
  };

  const pushMarkdownLine = (type: PreviewBlockType, line: string) => {
    if (currentMarkdownBlock?.type === type) {
      currentMarkdownBlock.lines.push(line);
      return;
    }

    flushMarkdownBlock();
    currentMarkdownBlock = {
      kind: 'markdown',
      type,
      lines: [line],
    };
  };

  const flushFence = (closingFenceLine?: string) => {
    if (!currentFence) return;

    const hasOnlyContextLines = currentFence.lines.every((line) => line.type === 'context');

    if (closingFenceLine && hasOnlyContextLines) {
      pushMarkdownLine('context', currentFence.fence.raw);
      currentFence.lines.forEach((line) => {
        pushMarkdownLine('context', line.content);
      });
      pushMarkdownLine('context', closingFenceLine);
    } else {
      flushMarkdownBlock();
      renderBlocks.push({
        kind: 'fenced-code',
        lines: currentFence.lines,
      });
    }

    currentFence = null;
  };

  blocks.forEach((block) => {
    block.lines.forEach((line) => {
      if (currentFence) {
        if (isFenceEnd(line, currentFence.fence)) {
          flushFence(line);
          return;
        }

        currentFence.lines.push({ type: block.type, content: line });
        return;
      }

      const fence = parseFenceStart(line);
      if (fence) {
        flushMarkdownBlock();
        currentFence = { fence, lines: [] };
        return;
      }

      pushMarkdownLine(block.type, line);
    });
  });

  flushFence();
  flushMarkdownBlock();

  return renderBlocks;
};
