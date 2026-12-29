import { useMemo, useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

import type { MergedChunk } from '@/client/diff/useExpandedLines';
import { extractFrontmatter, getFrontmatterLines } from '@/client/markdown/frontmatter';
import { computeFrontmatterDiff } from '@/client/markdown/frontmatterDiff';
import { FrontmatterTable } from '@/client/markdown/FrontmatterTable';
import {
  MarkdownCodeBlock,
  readCodeBlock,
  sharedMarkdownElements,
  styledElements,
} from '@/client/markdown/markdownElements';
import {
  buildPreviewBlocks,
  buildRenderBlocks,
  isPlainPreviewBlock,
  stripFrontmatterBlocks,
  type PreviewBlock,
  type PreviewBlockType,
} from '@/client/markdown/markdownPreviewBlocks';
import { safeUrl } from '@/client/markdown/markdownUtils';
import { useMarkdownSources } from '@/client/markdown/useMarkdownSources';
import { PreviewModeTabs, type PreviewMode } from '@/client/viewers/PreviewModeTabs';
import { TextDiffViewer } from '@/client/viewers/TextDiffViewer';
import type { DiffViewerBodyProps } from '@/client/viewers/types';
import { MermaidDiagram } from '@/client/widgets/MermaidDiagram';
import type { DiffFile } from '@/types/diff';

type SyntaxTheme = DiffViewerBodyProps['syntaxTheme'];

const getMarkdownComponents = (syntaxTheme: SyntaxTheme) => ({
  ...styledElements({
    h1: 'text-[26px] font-semibold mt-6 mb-2 first:mt-0',
    h2: 'text-[22px] font-semibold mt-6 mb-2 first:mt-0',
    h3: 'text-xl font-semibold mt-6 mb-2 first:mt-0',
    h4: 'text-lg font-semibold mt-6 mb-2 first:mt-0',
    h5: 'text-base font-semibold uppercase tracking-wide mt-6 mb-2 first:mt-0',
    h6: 'text-base font-semibold mt-6 mb-2 first:mt-0',
    p: 'text-base leading-7',
    ul: 'list-disc pl-6 text-base space-y-1',
    ol: 'list-decimal pl-6 text-base space-y-1',
    li: undefined,
    blockquote: 'border-l-4 border-github-border pl-4 text-github-text-muted italic',
    hr: 'border-github-border',
    th: 'px-3 py-2 text-left font-semibold border border-github-border',
    td: 'px-3 py-2 border border-github-border',
  }),
  ...sharedMarkdownElements,
  pre: ({ children }: { children?: ReactNode }) => {
    const { language, code } = readCodeBlock(children);
    if (language === 'mermaid' && code.trim()) return <MermaidDiagram chart={code} />;
    return (
      <MarkdownCodeBlock
        className="markdown-preview-code border border-github-border bg-github-bg-secondary p-3 overflow-x-auto text-sm"
        syntaxTheme={syntaxTheme}
      >
        {children}
      </MarkdownCodeBlock>
    );
  },
  code: ({ className, children }: { className?: string; children?: ReactNode }) => (
    <code
      className={
        className ||
        'px-1 py-0.5 rounded bg-github-bg-tertiary border border-github-border text-sm font-mono'
      }
    >
      {children}
    </code>
  ),
  table: ({ children }: { children?: ReactNode }) => (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">{children}</table>
    </div>
  ),
});

function Markdown({ syntaxTheme, children }: { syntaxTheme: SyntaxTheme; children: string }) {
  const components = useMemo(() => getMarkdownComponents(syntaxTheme), [syntaxTheme]);
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} urlTransform={safeUrl} components={components}>
      {children}
    </ReactMarkdown>
  );
}

const BLOCK_CLASS: Record<PreviewBlockType, string> = {
  add: 'border-l-4 border-diff-addition-border',
  change: 'border-l-4 border-diff-addition-border',
  delete: 'border-l-4 border-diff-deletion-border',
  context: 'border-l-4 border-transparent',
};

const CODE_LINE_COLOR: Record<PreviewBlockType, string> = {
  add: 'bg-diff-addition-bg',
  change: 'bg-diff-addition-bg',
  delete: 'bg-diff-deletion-bg',
  context: '',
};

type FrontmatterSources = {
  baseContent: string | null;
  targetContent: string | null;
  fileStatus: DiffFile['status'];
  diffStartsAtFileTop: boolean;
};

function readFrontmatter({
  baseContent,
  targetContent,
  fileStatus,
  diffStartsAtFileTop,
}: FrontmatterSources) {
  const base = fileStatus === 'added' ? '' : baseContent;
  const target = fileStatus === 'deleted' ? '' : targetContent;

  if (base === null || target === null) {
    const isBaseMissing = target !== null;
    const label = isBaseMissing
      ? 'Frontmatter (target only — base unavailable)'
      : 'Frontmatter (base only — target unavailable)';
    const { data } = extractFrontmatter(target ?? base ?? '');
    const table = <FrontmatterTable mode="snapshot" data={data} label={label} />;
    return { table, baseLines: [], targetLines: [] };
  }

  const entries = computeFrontmatterDiff(
    extractFrontmatter(base).data,
    extractFrontmatter(target).data,
  );
  return {
    table: entries.some((entry) => entry.status !== 'unchanged') && (
      <FrontmatterTable mode="diff" entries={entries} label="Frontmatter" />
    ),
    baseLines: diffStartsAtFileTop ? getFrontmatterLines(base) : [],
    targetLines: diffStartsAtFileTop ? getFrontmatterLines(target) : [],
  };
}

function MarkdownDiffPreview({
  blocks,
  syntaxTheme,
  ...sources
}: FrontmatterSources & { blocks: PreviewBlock[]; syntaxTheme: SyntaxTheme }) {
  const { table, baseLines, targetLines } = readFrontmatter(sources);
  const renderBlocks = buildRenderBlocks(stripFrontmatterBlocks(blocks, baseLines, targetLines));

  return (
    <div className="space-y-4">
      {table}
      {renderBlocks.map((block, index) => {
        if (block.kind === 'fenced-code') {
          return (
            <div key={index} className="px-4">
              <div className="markdown-preview-code overflow-x-auto rounded border border-github-border bg-github-bg-secondary text-sm font-mono text-github-text-primary">
                {block.lines.map((line, lineIndex) => (
                  <div
                    key={lineIndex}
                    className={`${BLOCK_CLASS[line.type]} ${CODE_LINE_COLOR[line.type]} whitespace-pre px-3 py-1`}
                  >
                    {line.content || ' '}
                  </div>
                ))}
              </div>
            </div>
          );
        }

        const content = block.lines.join('\n').trim();
        if (!content) return null;
        return (
          <div key={index} className={`px-4 ${BLOCK_CLASS[block.type]}`}>
            {isPlainPreviewBlock(block.lines) ? (
              <pre className="whitespace-pre-wrap text-sm text-github-text-primary font-mono">
                {content}
              </pre>
            ) : (
              <Markdown syntaxTheme={syntaxTheme}>{content}</Markdown>
            )}
          </div>
        );
      })}
    </div>
  );
}

function MarkdownFilePreview({
  content,
  syntaxTheme,
}: {
  content: string;
  syntaxTheme: SyntaxTheme;
}) {
  const { data, content: body } = extractFrontmatter(content);
  return (
    <div className="space-y-4">
      <FrontmatterTable mode="snapshot" data={data} />
      <Markdown syntaxTheme={syntaxTheme}>{body}</Markdown>
    </div>
  );
}

const textOf = (chunks: MergedChunk[]) =>
  chunks.flatMap(({ lines }) => lines.map(({ content }) => content)).join('\n');

const startsAtFileTop = ([first]: MergedChunk[]) =>
  first !== undefined && (first.oldStart <= 1 || first.newStart <= 1);

export function MarkdownDiffViewer(props: DiffViewerBodyProps) {
  const { file, baseCommitish, targetCommitish, mergedChunks, isWholeFile, syntaxTheme } = props;
  const [mode, setMode] = useState<PreviewMode>('raw');
  const { contents, partialFailureLabel } = useMarkdownSources(
    file,
    isWholeFile ? undefined : baseCommitish,
    isWholeFile ? undefined : targetCommitish,
  );

  const previewBlocks = useMemo(() => buildPreviewBlocks(mergedChunks), [mergedChunks]);

  return (
    <div className="bg-github-bg-primary">
      <div className="flex items-center justify-between border-b border-github-border px-4 py-2">
        <PreviewModeTabs mode={mode} onModeChange={setMode} />
      </div>

      {mode === 'raw' && <TextDiffViewer {...props} />}

      {mode === 'preview' && (
        <div className="p-4">
          {isWholeFile ? (
            <MarkdownFilePreview content={textOf(mergedChunks)} syntaxTheme={syntaxTheme} />
          ) : (
            <>
              {partialFailureLabel && (
                <div className="text-sm text-github-text-muted mb-3">{partialFailureLabel}</div>
              )}
              <MarkdownDiffPreview
                blocks={previewBlocks}
                syntaxTheme={syntaxTheme}
                baseContent={contents.base}
                targetContent={contents.target}
                fileStatus={file.status}
                diffStartsAtFileTop={startsAtFileTop(mergedChunks)}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}
