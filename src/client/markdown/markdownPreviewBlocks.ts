import type { MergedChunk } from '@/client/diff/useExpandedLines';
import type { DiffLine } from '@/types/diff';

export type PreviewBlockType = 'add' | 'delete' | 'change' | 'context';

export type PreviewBlock = {
  type: PreviewBlockType;
  lines: string[];
};

type CodeLine = { type: PreviewBlockType; content: string };
type Fence = { opening: string; lines: CodeLine[] };
type RenderBlock =
  | ({ kind: 'markdown' } & PreviewBlock)
  | { kind: 'fenced-code'; lines: CodeLine[] };

const REFERENCE_DEFINITION = /^\s*\[[^\]]+\]:\s+\S+/;
const FOOTNOTE_DEFINITION = /^\s*\[\^[^\]]+\]:\s+/;
const HTML_COMMENT = /^\s*<!--.*-->\s*$/;
const FENCE = /^\s{0,3}(`{3,}|~{3,})(.*)$/;

export function buildPreviewBlocks(chunks: MergedChunk[]): PreviewBlock[] {
  const blocks: PreviewBlock[] = [];
  chunks.forEach((chunk) => {
    let previous: PreviewBlockType = 'context';
    chunk.lines.forEach((line) => {
      const type = previewTypeOf(line, previous);
      const last = blocks.at(-1);
      if (last !== undefined && last.type === type) {
        last.lines.push(line.content);
      } else {
        blocks.push({ type, lines: [line.content] });
      }
      previous = type;
    });
  });
  return blocks;
}

export function stripFrontmatterBlocks(
  blocks: PreviewBlock[],
  baseLines: string[],
  targetLines: string[],
): PreviewBlock[] {
  let baseIndex = 0;
  let targetIndex = 0;
  let isStripping = baseLines.length > 0 || targetLines.length > 0;

  function isInFrontmatter(type: PreviewBlockType, line: string): boolean {
    const isInBase = baseLines[baseIndex] === line;
    const isInTarget = targetLines[targetIndex] === line;
    if (type === 'delete') {
      return isInBase;
    }
    if (type === 'add' || type === 'change') {
      return isInTarget;
    }
    return (baseLines.length === 0 || isInBase) && (targetLines.length === 0 || isInTarget);
  }

  function isKept(type: PreviewBlockType, line: string): boolean {
    if (!isStripping) {
      return true;
    }
    if (!isInFrontmatter(type, line.replace(/\r$/, ''))) {
      isStripping = false;
      return true;
    }

    if (type === 'delete' || type === 'context') {
      baseIndex++;
    }
    if (type !== 'delete') {
      targetIndex++;
    }
    isStripping = baseIndex < baseLines.length || targetIndex < targetLines.length;
    return false;
  }

  return blocks
    .map((block) => ({
      type: block.type,
      lines: block.lines.filter((line) => isKept(block.type, line)),
    }))
    .filter((block) => block.lines.length > 0);
}

export function isPlainPreviewBlock(lines: string[]): boolean {
  return lines.every(
    (line) =>
      line.trim() === '' ||
      REFERENCE_DEFINITION.test(line) ||
      FOOTNOTE_DEFINITION.test(line) ||
      HTML_COMMENT.test(line),
  );
}

export function buildRenderBlocks(blocks: PreviewBlock[]): RenderBlock[] {
  const rendered: RenderBlock[] = [];
  const lines = blocks.flatMap((block) =>
    block.lines.map((content) => ({ type: block.type, content })),
  );
  let fence: Fence | null = null;

  for (const line of lines) {
    if (fence === null) {
      if (FENCE.test(line.content)) {
        fence = { opening: line.content, lines: [] };
      } else {
        addMarkdownLine(rendered, line);
      }
      continue;
    }

    if (closesFence(line.content, fence.opening)) {
      rendered.push(closedFence(fence, line.content));
      fence = null;
    } else {
      fence.lines.push(line);
    }
  }

  if (fence !== null) {
    rendered.push({ kind: 'fenced-code', lines: fence.lines });
  }
  return rendered;
}

function previewTypeOf(line: DiffLine, previous: PreviewBlockType): PreviewBlockType {
  if (line.type === 'normal') {
    return 'context';
  }
  if (line.type === 'delete') {
    return 'delete';
  }

  const isReplacing = previous === 'delete' || previous === 'change';
  if (isReplacing) {
    return 'change';
  }
  return 'add';
}

function addMarkdownLine(rendered: RenderBlock[], line: CodeLine): void {
  const last = rendered.at(-1);
  if (last !== undefined && last.kind === 'markdown' && last.type === line.type) {
    last.lines.push(line.content);
  } else {
    rendered.push({ kind: 'markdown', type: line.type, lines: [line.content] });
  }
}

function closesFence(line: string, opening: string): boolean {
  const [, marker, trailingText] = FENCE.exec(line) ?? [];
  const [, openingMarker] = FENCE.exec(opening) ?? [];
  if (!marker || !openingMarker || trailingText?.trim()) {
    return false;
  }
  return marker.startsWith(openingMarker);
}

function closedFence(fence: Fence, closing: string): RenderBlock {
  const isUnchanged = fence.lines.every((line) => line.type === 'context');
  if (!isUnchanged) {
    return { kind: 'fenced-code', lines: fence.lines };
  }

  const code = fence.lines.map((line) => line.content);
  return { kind: 'markdown', type: 'context', lines: [fence.opening, ...code, closing] };
}
