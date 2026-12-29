import type { MergedChunk } from '@/client/diff/useExpandedLines';

export type PreviewBlockType = 'add' | 'delete' | 'change' | 'context';

export type PreviewBlock = {
  type: PreviewBlockType;
  lines: string[];
};

type RenderBlock =
  | ({ kind: 'markdown' } & PreviewBlock)
  | { kind: 'fenced-code'; lines: { type: PreviewBlockType; content: string }[] };

export function buildPreviewBlocks(chunks: MergedChunk[]): PreviewBlock[] {
  const blocks: PreviewBlock[] = [];
  for (const { lines } of chunks) {
    let previous: PreviewBlockType = 'context';
    for (const line of lines) {
      const replaces = previous === 'delete' || previous === 'change';
      const added = replaces ? 'change' : 'add';
      const type = { add: added, delete: 'delete', normal: 'context' }[
        line.type
      ] as PreviewBlockType;
      const last = blocks.at(-1);
      if (last?.type === type) last.lines.push(line.content);
      else blocks.push({ type, lines: [line.content] });
      previous = type;
    }
  }
  return blocks;
}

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

const REFERENCE_DEFINITION = /^\s*\[[^\]]+\]:\s+\S+/;
const FOOTNOTE_DEFINITION = /^\s*\[\^[^\]]+\]:\s+/;
const HTML_COMMENT = /^\s*<!--.*-->\s*$/;
const FENCE = /^\s{0,3}(`{3,}|~{3,})(.*)$/;

export const isPlainPreviewBlock = (lines: string[]) =>
  lines.every(
    (line) =>
      !line.trim() ||
      REFERENCE_DEFINITION.test(line) ||
      FOOTNOTE_DEFINITION.test(line) ||
      HTML_COMMENT.test(line),
  );

function closesFence(line: string, opening: string): boolean {
  const [, marker, rest] = FENCE.exec(line) ?? [];
  const [, openingMarker] = FENCE.exec(opening) ?? [];
  return Boolean(marker && openingMarker && !rest?.trim() && marker.startsWith(openingMarker));
}

export function buildRenderBlocks(blocks: PreviewBlock[]): RenderBlock[] {
  const rendered: RenderBlock[] = [];
  let fence: { opening: string; lines: { type: PreviewBlockType; content: string }[] } | null =
    null;

  for (const { type, lines } of blocks) {
    for (const line of lines) {
      if (!fence) {
        const last = rendered.at(-1);
        if (FENCE.test(line)) fence = { opening: line, lines: [] };
        else if (last?.kind === 'markdown' && last.type === type) last.lines.push(line);
        else rendered.push({ kind: 'markdown', type, lines: [line] });
      } else if (closesFence(line, fence.opening)) {
        const code = fence.lines.map(({ content }) => content);
        rendered.push(
          fence.lines.every((entry) => entry.type === 'context')
            ? { kind: 'markdown', type: 'context', lines: [fence.opening, ...code, line] }
            : { kind: 'fenced-code', lines: fence.lines },
        );
        fence = null;
      } else {
        fence.lines.push({ type, content: line });
      }
    }
  }
  if (fence) rendered.push({ kind: 'fenced-code', lines: fence.lines });
  return rendered;
}
