import React from 'react';

import { getFileExtension } from '@/utils/fileUtils';

const MARKDOWN_EXTENSIONS = new Set(['md', 'markdown']);

export function isMarkdownFile(filename: string): boolean {
  if (!filename) return false;

  const extension = getFileExtension(filename);
  return extension ? MARKDOWN_EXTENSIONS.has(extension) : false;
}

export const isSafeUrl = (url: string) => /^(https?:|mailto:|#|\.{0,2}\/|\/)/i.test(url.trim());

export const safeUrl = (url: string) => (isSafeUrl(url) ? url : '');

export const isElementWithCodeProps = (
  node: React.ReactNode,
): node is React.ReactElement<{
  className?: string;
  children?: React.ReactNode;
}> => React.isValidElement(node);

export function extractMarkdownText(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractMarkdownText).join('');
  return isElementWithCodeProps(node) ? extractMarkdownText(node.props.children) : '';
}
