import { createElement, type ReactNode } from 'react';

import type { AppearanceSettings } from '@/client/settings/appearanceSettings';
import {
  extractMarkdownText,
  isElementWithCodeProps,
  isSafeUrl,
} from '@/client/markdown/markdownUtils';

import { PrismSyntaxHighlighter } from '@/client/syntax/PrismSyntaxHighlighter';

type StyledTag = Exclude<keyof HTMLElementTagNameMap, 'a' | 'img' | 'pre' | 'code'>;

export function styledElements(classNames: Partial<Record<StyledTag, string | undefined>>) {
  return Object.fromEntries(
    Object.entries(classNames).map(([tag, className]) => [
      tag,
      ({ children }: { children?: ReactNode }) => createElement(tag, { className }, children),
    ]),
  );
}

export const sharedMarkdownElements = {
  a: ({ href, children }: { href?: string; children?: ReactNode }) => {
    const safeHref = href ?? '';
    if (!safeHref || !isSafeUrl(safeHref)) {
      return <span>{children}</span>;
    }
    const isExternal = safeHref.startsWith('http');
    return (
      <a
        href={safeHref}
        target={isExternal ? '_blank' : undefined}
        rel={isExternal ? 'noreferrer' : undefined}
        className="text-sky-400 hover:text-sky-300 underline underline-offset-4"
      >
        {children}
      </a>
    );
  },
  img: ({ src, alt }: { src?: string; alt?: string }) => {
    const safeSrc = src ?? '';
    if (!safeSrc || !isSafeUrl(safeSrc)) {
      return null;
    }
    return (
      <img
        src={safeSrc}
        alt={alt ?? ''}
        loading="lazy"
        className="max-w-full rounded border border-github-border"
      />
    );
  },
  ...styledElements({
    thead: 'bg-github-bg-secondary',
    tbody: undefined,
    tr: 'border-b border-github-border',
  }),
};

export function readCodeBlock(children: ReactNode) {
  const nodes = Array.isArray(children) ? children : [children];
  const codeElement = nodes.find(isElementWithCodeProps);
  const language = /language-(\S+)/.exec(codeElement?.props.className ?? '')?.[1];
  const code = extractMarkdownText(codeElement ?? children).replace(/\n$/, '');
  return { language, code };
}

export function MarkdownCodeBlock({
  className,
  syntaxTheme,
  children,
}: {
  className: string;
  syntaxTheme?: AppearanceSettings['syntaxTheme'];
  children?: ReactNode;
}) {
  const { language, code } = readCodeBlock(children);
  return (
    <pre className={className}>
      {code.trim() ? (
        <PrismSyntaxHighlighter
          code={code}
          language={language}
          syntaxTheme={syntaxTheme}
          className="font-mono text-github-text-primary"
        />
      ) : (
        children
      )}
    </pre>
  );
}
