import { Fragment } from 'react';

import { DiffChunk } from '@/client/diff/DiffChunk';
import { ExpandButton } from '@/client/diff/ExpandButton';
import type { DiffViewerBodyProps } from '@/client/viewers/types';

export function TextDiffViewer({
  file,
  diffMode,
  baseCommitish: _baseCommitish,
  targetCommitish,
  mergedChunks,
  isExpandLoading,
  expandHiddenLines,
  expandAllBetweenChunks,
  cursor,
  commentTrigger,
  ...chunkProps
}: DiffViewerBodyProps) {
  const buttonProps = { isLoading: isExpandLoading, canExpand: targetCommitish !== 'stdin' };
  const lastChunk = mergedChunks.at(-1);
  const lastIndex = lastChunk?.originalIndices.at(-1) ?? 0;

  return (
    <>
      {mergedChunks.map((chunk, chunkIndex) => {
        const firstIndex = chunk.originalIndices[0] ?? 0;
        return (
          <Fragment key={chunkIndex}>
            <ExpandButton
              {...buttonProps}
              direction={chunkIndex === 0 ? 'down' : 'both'}
              hiddenLines={chunk.hiddenLinesBefore}
              onExpandUp={() => expandHiddenLines(file, firstIndex - 1, 'down')}
              onExpandDown={() => expandHiddenLines(file, firstIndex, 'up')}
              onExpandAll={() => expandAllBetweenChunks(file, firstIndex, chunk.hiddenLinesBefore)}
            />
            <div id={`chunk-${file.path.replaceAll(/[^a-zA-Z0-9]/g, '-')}-${chunkIndex}`}>
              <DiffChunk
                {...chunkProps}
                chunk={chunk}
                chunkIndex={chunkIndex}
                mode={diffMode}
                cursor={cursor?.chunkIndex === chunkIndex ? cursor : null}
                commentTrigger={commentTrigger?.chunkIndex === chunkIndex ? commentTrigger : null}
                filename={file.path}
              />
            </div>
          </Fragment>
        );
      })}
      {lastChunk && (
        <ExpandButton
          {...buttonProps}
          direction="up"
          hiddenLines={lastChunk.hiddenLinesAfter}
          onExpandUp={() => expandHiddenLines(file, lastIndex, 'down')}
          onExpandAll={() => expandHiddenLines(file, lastIndex, 'down', lastChunk.hiddenLinesAfter)}
        />
      )}
    </>
  );
}
