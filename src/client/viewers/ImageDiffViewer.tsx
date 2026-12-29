import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { DEFAULT_DIFF_VIEW_MODE } from '@/client/diff/diffMode';

import type { DiffViewerBodyProps } from '@/client/viewers/types';
import type { DiffFile } from '@/types/diff';
import { fileService } from '@/client/api/fileService';
import { useReviewAddress } from '@/client/page/ReviewAddressContext';

type ImageInfo = { width: number; height: number; size: number };

const formatFileSize = (bytes: number): string => {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const describeImage = ({ width, height, size }: ImageInfo): string =>
  [width && height ? `W: ${width}px | H: ${height}px` : '', formatFileSize(size)]
    .filter(Boolean)
    .join(' | ');

const checkerboardStyle = {
  backgroundImage: `
      linear-gradient(45deg, #ccc 25%, transparent 25%, transparent 75%, #ccc 75%),
      linear-gradient(45deg, #ccc 25%, transparent 25%, transparent 75%, #ccc 75%)
    `,
  backgroundSize: '20px 20px',
  backgroundPosition: '0 0, 10px 10px',
  backgroundColor: 'white',
};

function ImagePanel({
  src,
  alt,
  caption,
  fillsColumn = false,
}: {
  src: string;
  alt: string;
  caption: string;
  fillsColumn?: boolean;
}) {
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);
  const [hasFailed, setHasFailed] = useState(false);

  const { data: size } = useQuery({
    queryKey: ['image-size', src],
    queryFn: async () => (await fileService.blob(src)).size,
    enabled: dimensions !== null,
    staleTime: 0,
    gcTime: 0,
  });
  const info: ImageInfo | null = dimensions && size !== undefined ? { ...dimensions, size } : null;

  return (
    <div className="text-center">
      <div
        className={`${fillsColumn ? '' : 'inline-block '}border border-github-border rounded-md p-4 bg-github-bg-secondary`}
      >
        <div className="text-github-text-muted mb-2" style={{ fontSize: '14px' }}>
          {caption}
        </div>
        <img
          src={src}
          alt={alt}
          className="max-w-full max-h-96 border border-github-border rounded mx-auto"
          style={{ ...checkerboardStyle, ...(hasFailed && { display: 'none' }) }}
          onLoad={({ currentTarget: { naturalWidth: width, naturalHeight: height } }) =>
            setDimensions({ width, height })
          }
          onError={() => setHasFailed(true)}
        />
        {hasFailed && (
          <div className="text-github-text-muted text-sm mt-2">Image could not be loaded</div>
        )}
        {info && (info.width > 0 || info.size > 0) && (
          <div className="text-github-text-muted mt-2" style={{ fontSize: '14px' }}>
            {describeImage(info)}
          </div>
        )}
      </div>
    </div>
  );
}

type Heading = { text: string; tone: string };

const MODIFIED: Heading = { text: 'Modified Image', tone: 'text-github-text-primary' };
const HEADINGS: Partial<Record<DiffFile['status'], Heading>> = {
  deleted: { text: 'Deleted Image', tone: 'text-github-danger' },
  added: { text: 'Added Image', tone: 'text-diff-addition-text' },
};

export function ImageDiffViewer({
  file,
  diffMode,
  baseCommitish,
  targetCommitish,
}: DiffViewerBodyProps) {
  const review = useReviewAddress();
  const isSplit = (diffMode ?? DEFAULT_DIFF_VIEW_MODE) === 'split';
  const oldPath = file.oldPath || file.path;
  const oldSrc = fileService.url(review, oldPath, baseCommitish || 'HEAD~1');
  const newSrc = fileService.url(review, file.path, targetCommitish || 'HEAD');

  const heading = HEADINGS[file.status] ?? MODIFIED;
  const isOnlyOne = heading !== MODIFIED;
  const previous = (
    <ImagePanel
      key={`old:${oldSrc}`}
      src={oldSrc}
      alt={`Previous version of ${oldPath}`}
      caption="Previous version:"
      fillsColumn={isSplit && !isOnlyOne}
    />
  );
  const current = (
    <ImagePanel
      key={`new:${newSrc}`}
      src={newSrc}
      alt={isOnlyOne ? `New image ${file.path}` : `Current version of ${file.path}`}
      caption={isOnlyOne ? 'New file:' : 'Current version:'}
      fillsColumn={isSplit && !isOnlyOne}
    />
  );

  return (
    <div className="bg-github-bg-primary p-4">
      <div className={`text-center ${isOnlyOne ? 'mb-2' : 'mb-4'}`}>
        <span className={`font-medium ${heading.tone}`}>{heading.text}</span>
      </div>
      <div className={isSplit && !isOnlyOne ? 'grid grid-cols-2 gap-4' : 'space-y-6'}>
        {file.status !== 'added' && previous}
        {file.status !== 'deleted' && current}
      </div>
    </div>
  );
}
