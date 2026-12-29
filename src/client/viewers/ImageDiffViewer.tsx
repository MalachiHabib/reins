import { useQuery } from '@tanstack/react-query';
import { type ReactNode, type SyntheticEvent, useState } from 'react';

import type { DiffViewerBodyProps } from '@/client/viewers/types';
import { fileService } from '@/client/api/fileService';
import { useReviewAddress } from '@/client/page/ReviewAddressContext';

type ImageInfo = { width: number; height: number; size: number };

const BYTES_PER_KB = 1024;
const BYTES_PER_MB = BYTES_PER_KB * 1024;

const checkerboardStyle = {
  backgroundImage: `
      linear-gradient(45deg, #ccc 25%, transparent 25%, transparent 75%, #ccc 75%),
      linear-gradient(45deg, #ccc 25%, transparent 25%, transparent 75%, #ccc 75%)
    `,
  backgroundSize: '20px 20px',
  backgroundPosition: '0 0, 10px 10px',
  backgroundColor: 'white',
};

export function ImageDiffViewer({
  file,
  diffMode,
  baseCommitish,
  targetCommitish,
}: DiffViewerBodyProps) {
  const review = useReviewAddress();
  const oldPath = file.oldPath || file.path;
  const oldSource = fileService.url(review, oldPath, baseCommitish || 'HEAD~1');
  const newSource = fileService.url(review, file.path, targetCommitish || 'HEAD');

  if (file.status === 'deleted') {
    return (
      <SingleImage title="Deleted Image" tone="text-github-danger">
        <ImagePanel
          key={oldSource}
          source={oldSource}
          alt={`Previous version of ${oldPath}`}
          caption="Previous version:"
        />
      </SingleImage>
    );
  }

  if (file.status === 'added') {
    return (
      <SingleImage title="Added Image" tone="text-diff-addition-text">
        <ImagePanel
          key={newSource}
          source={newSource}
          alt={`New image ${file.path}`}
          caption="New file:"
        />
      </SingleImage>
    );
  }

  const isSplit = diffMode === 'split';
  const layoutClass = isSplit ? 'grid grid-cols-2 gap-4' : 'space-y-6';
  return (
    <div className="bg-github-bg-primary p-4">
      <div className="text-center mb-4">
        <span className="font-medium text-github-text-primary">Modified Image</span>
      </div>
      <div className={layoutClass}>
        <ImagePanel
          key={`old:${oldSource}`}
          source={oldSource}
          alt={`Previous version of ${oldPath}`}
          caption="Previous version:"
          isInColumn={isSplit}
        />
        <ImagePanel
          key={`new:${newSource}`}
          source={newSource}
          alt={`Current version of ${file.path}`}
          caption="Current version:"
          isInColumn={isSplit}
        />
      </div>
    </div>
  );
}

function SingleImage({
  title,
  tone,
  children,
}: {
  title: string;
  tone: string;
  children: ReactNode;
}) {
  return (
    <div className="bg-github-bg-primary p-4">
      <div className="text-center mb-2">
        <span className={`font-medium ${tone}`}>{title}</span>
      </div>
      <div className="space-y-6">{children}</div>
    </div>
  );
}

function ImagePanel({
  source,
  alt,
  caption,
  isInColumn = false,
}: {
  source: string;
  alt: string;
  caption: string;
  isInColumn?: boolean;
}) {
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);
  const [hasFailed, setHasFailed] = useState(false);

  const { data: size } = useQuery({
    queryKey: ['image-size', source],
    queryFn: async () => (await fileService.blob(source)).size,
    enabled: dimensions !== null,
    staleTime: 0,
    gcTime: 0,
  });
  const hasLoaded = dimensions !== null && size !== undefined;
  const widthClass = isInColumn ? '' : 'inline-block ';

  function handleLoad(event: SyntheticEvent<HTMLImageElement>): void {
    const image = event.currentTarget;
    setDimensions({ width: image.naturalWidth, height: image.naturalHeight });
  }

  function handleError(): void {
    setHasFailed(true);
  }

  return (
    <div className="text-center">
      <div
        className={`${widthClass}border border-github-border rounded-md p-4 bg-github-bg-secondary`}
      >
        <div className="text-github-text-muted mb-2" style={{ fontSize: '14px' }}>
          {caption}
        </div>
        <img
          src={source}
          alt={alt}
          className="max-w-full max-h-96 border border-github-border rounded mx-auto"
          style={{ ...checkerboardStyle, ...(hasFailed && { display: 'none' }) }}
          onLoad={handleLoad}
          onError={handleError}
        />
        {hasFailed && (
          <div className="text-github-text-muted text-sm mt-2">Image could not be loaded</div>
        )}
        {hasLoaded && (dimensions.width > 0 || size > 0) && (
          <div className="text-github-text-muted mt-2" style={{ fontSize: '14px' }}>
            {describeImage({ ...dimensions, size })}
          </div>
        )}
      </div>
    </div>
  );
}

function describeImage(image: ImageInfo): string {
  const parts: string[] = [];
  if (image.width > 0 && image.height > 0) {
    parts.push(`W: ${image.width}px | H: ${image.height}px`);
  }
  if (image.size > 0) {
    parts.push(formatFileSize(image.size));
  }
  return parts.join(' | ');
}

function formatFileSize(bytes: number): string {
  if (bytes < BYTES_PER_KB) {
    return `${bytes} B`;
  }
  if (bytes < BYTES_PER_MB) {
    return `${(bytes / BYTES_PER_KB).toFixed(1)} KB`;
  }
  return `${(bytes / BYTES_PER_MB).toFixed(1)} MB`;
}
