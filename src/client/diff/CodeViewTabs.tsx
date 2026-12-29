import { FileDiff, FileText } from 'lucide-react';

import { PIPED_DIFF_REASON } from '@/client/diff/fileView';
import { SegmentButton } from '@/client/shared/SegmentButton';
import type { CodeView } from '@/types/diff';

export function CodeViewTabs({
  view,
  isPiped = false,
  onChange,
}: {
  view: CodeView;
  isPiped?: boolean;
  onChange: (view: CodeView) => void;
}) {
  const isWholeFile = view === 'file' && !isPiped;
  return (
    <div
      role="group"
      aria-label="Show files as"
      className="mb-1 flex items-center gap-0.5 rounded-md border border-github-border p-0.5"
    >
      <SegmentButton
        isSelected={!isWholeFile}
        label="Diff"
        title="Show every file as a diff"
        Icon={FileDiff}
        onClick={() => onChange('diff')}
      />
      <SegmentButton
        isSelected={isWholeFile}
        label="File"
        title={isPiped ? PIPED_DIFF_REASON : 'Show every file whole, with comments on any line'}
        Icon={FileText}
        disabled={isPiped}
        onClick={() => onChange('file')}
      />
    </div>
  );
}
