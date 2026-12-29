import { createContext, useContext, useMemo, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';

import { parseSuggestionBlocks } from '@/utils/suggestionUtils';
import { openDiagram } from '@/client/widgets/diagramEvents';
import { splitSnippets } from '@/client/comments/snippets';
import { extractMarkdownText, safeUrl } from '@/client/markdown/markdownUtils';

import { CodeSnippet } from '@/client/comments/CodeSnippet';
import { DiffCodeLine } from '@/client/diff/DiffCodeLine';
import {
  MarkdownCodeBlock,
  readCodeBlock,
  sharedMarkdownElements,
  styledElements,
} from '@/client/markdown/markdownElements';
import { MermaidDiagram } from '@/client/widgets/MermaidDiagram';
import type { AppearanceSettings } from '@/client/settings/appearanceSettings';

const COMMENT_REMARK_PLUGINS = [remarkGfm, remarkBreaks];

const MERMAID_FRAME_CLASSES =
  'my-2 rounded-md border border-github-border bg-github-bg-secondary p-3';

const SMALL_HEADING_CLASS = 'text-sm font-semibold mt-3 mb-1 first:mt-0';

type SuggestionLinesProps = {
  code: string;
  type: 'add' | 'delete';
  filename?: string;
  syntaxTheme?: AppearanceSettings['syntaxTheme'];
};

const SuggestionLines = ({ code, type, ...codeProps }: SuggestionLinesProps) =>
  code.split('\n').map((content, index) => (
    <div key={index} className={type === 'add' ? 'bg-diff-addition-bg' : 'bg-diff-deletion-bg'}>
      <DiffCodeLine line={{ type, content }} showPrefixBorder={false} {...codeProps} />
    </div>
  ));

const getDiffCodeLineClass = (line: string) => {
  if (line.startsWith('+')) return 'bg-diff-addition-bg';
  if (line.startsWith('-')) return 'bg-diff-deletion-bg';
  return '';
};

function CommentDiffCodeBlock({ code }: { code: string }) {
  return (
    <div className="my-2 rounded-md border border-github-border bg-github-bg-secondary overflow-x-auto font-mono text-xs leading-5">
      {code.split('\n').map((line, index) => (
        <div key={index} className={`px-3 whitespace-pre ${getDiffCodeLineClass(line)}`}>
          {line || ' '}
        </div>
      ))}
    </div>
  );
}

const getCommentMarkdownComponents = (syntaxTheme?: AppearanceSettings['syntaxTheme']) => ({
  ...styledElements({
    h1: 'text-lg font-semibold mt-4 mb-2 first:mt-0',
    h2: 'text-base font-semibold mt-4 mb-2 first:mt-0',
    h3: SMALL_HEADING_CLASS,
    h4: SMALL_HEADING_CLASS,
    h5: SMALL_HEADING_CLASS,
    h6: SMALL_HEADING_CLASS,
    p: 'my-2 first:mt-0 last:mb-0 whitespace-pre-wrap',
    ul: 'list-disc pl-5 my-2 first:mt-0 last:mb-0 space-y-0.5',
    ol: 'list-decimal pl-5 my-2 first:mt-0 last:mb-0 space-y-0.5',
    li: 'whitespace-pre-wrap',
    blockquote: 'border-l-4 border-github-border pl-3 my-2 text-github-text-muted',
    hr: 'my-3 border-github-border',
    th: 'px-2 py-1 text-left font-semibold border border-github-border',
    td: 'px-2 py-1 border border-github-border',
  }),
  ...sharedMarkdownElements,
  pre: ({ children }: { children?: ReactNode }) => {
    const { language, code } = readCodeBlock(children);
    if (language === 'diff' && code) return <CommentDiffCodeBlock code={code} />;
    if (language === 'mermaid' && code) {
      return <MermaidDiagram chart={code} className={MERMAID_FRAME_CLASSES} />;
    }
    return (
      <MarkdownCodeBlock
        className="my-2 rounded-md border border-github-border bg-github-bg-secondary p-3 overflow-x-auto text-xs leading-5"
        syntaxTheme={syntaxTheme}
      >
        {children}
      </MarkdownCodeBlock>
    );
  },
  code: ({ className, children }: { className?: string; children?: ReactNode }) =>
    className ? <code className={className}>{children}</code> : <InlineCode>{children}</InlineCode>,
  table: ({ children }: { children?: ReactNode }) => (
    <div className="overflow-x-auto my-2 first:mt-0 last:mb-0">
      <table className="border-collapse">{children}</table>
    </div>
  ),
});

type CommentBodyRendererProps = {
  body: string;
  originalCode?: string;
  filename?: string;
  syntaxTheme?: AppearanceSettings['syntaxTheme'];
};

export const DiagramViewsContext = createContext<ReadonlySet<string>>(new Set());

function InlineCode({ children }: { children?: ReactNode }) {
  const views = useContext(DiagramViewsContext);
  const text = extractMarkdownText(children).trim();
  if (views.has(text)) {
    return (
      <button
        type="button"
        onClick={() => openDiagram({ viewId: text })}
        title="Open this diagram"
        className="rounded border border-[#a371f7] px-1 py-0.5 font-mono text-[85%] text-[#a371f7] hover:bg-[#a371f7]/15"
      >
        ◇ {text}
      </button>
    );
  }
  return (
    <code className="px-1 py-0.5 rounded bg-github-bg-tertiary border border-github-border font-mono text-[85%]">
      {children}
    </code>
  );
}

type CommentPart = { text: string } | { suggestion: string };

function splitSuggestions(body: string): CommentPart[] {
  let end = 0;
  const parts = parseSuggestionBlocks(body).flatMap(
    ({ startIndex, endIndex, suggestedCode }): CommentPart[] => {
      const text = body.slice(end, startIndex);
      end = endIndex;
      return [{ text }, { suggestion: suggestedCode }];
    },
  );
  return [...parts, { text: body.slice(end) }];
}

export function CommentBodyRenderer({
  body,
  originalCode,
  ...codeProps
}: CommentBodyRendererProps) {
  const { syntaxTheme } = codeProps;
  const parts = useMemo(() => splitSuggestions(body), [body]);
  const markdownComponents = useMemo(
    () => getCommentMarkdownComponents(syntaxTheme),
    [syntaxTheme],
  );

  return (
    <div className="text-github-text-primary text-sm leading-6">
      {parts.map((part, index) => {
        if ('suggestion' in part) {
          return (
            <div
              key={index}
              className="my-2 border border-github-border rounded-md overflow-hidden"
            >
              <div className="font-mono text-sm">
                {originalCode && (
                  <SuggestionLines code={originalCode} type="delete" {...codeProps} />
                )}
                <SuggestionLines code={part.suggestion} type="add" {...codeProps} />
              </div>
            </div>
          );
        }
        return splitSnippets(part.text).map((piece, at) =>
          piece.type === 'code' ? (
            <CodeSnippet
              key={`${index}-${at}`}
              file={piece.file}
              start={piece.start}
              end={piece.end}
              syntaxTheme={syntaxTheme}
            />
          ) : (
            <div key={`${index}-${at}`}>
              <ReactMarkdown
                remarkPlugins={COMMENT_REMARK_PLUGINS}
                urlTransform={safeUrl}
                components={markdownComponents}
              >
                {piece.content}
              </ReactMarkdown>
            </div>
          ),
        );
      })}
    </div>
  );
}
