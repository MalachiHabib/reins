import React, { useMemo } from 'react';

import type { DiffSegment } from '@/client/diff/wordLevelDiff';

const DIFF_CLASS: Record<DiffSegment['type'], string> = {
  added: 'word-diff-added',
  removed: 'word-diff-removed',
  unchanged: '',
};

type WordLevelDiffHighlighterProps = {
  segments: DiffSegment[];
  className?: string;
};

export const WordLevelDiffHighlighter = React.memo(function WordLevelDiffHighlighter({
  segments,
  className = '',
}: WordLevelDiffHighlighterProps) {
  const renderedContent = useMemo(
    () =>
      segments.map((segment, index) => (
        <span key={index} className={DIFF_CLASS[segment.type]}>
          {segment.value}
        </span>
      )),
    [segments],
  );

  return <span className={className}>{renderedContent}</span>;
});
