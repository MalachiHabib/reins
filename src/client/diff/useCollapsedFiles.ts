import { useCallback, useEffect, useRef, useState } from 'react';

import type { DiffFile, DiffResponse } from '@/types/diff';

type UseCollapsedFilesOptions = {
  diffData: DiffResponse | null;
  resolvedSelectionKey: string | null;
  viewedFiles: Set<string>;
  hasLoadedInitialViewedFiles: boolean;
  toggleFileViewed: (path: string, file: DiffFile) => Promise<void>;
  setFilesViewed: (files: DiffFile[], viewed: boolean) => Promise<void>;
  isFileScrolledPastContainerTop: (path: string) => boolean;
  scrollFileIntoDiffContainer: (path: string) => void;
};

function withFiles(collapsed: Set<string>, paths: string[], isCollapsed: boolean): Set<string> {
  if (isCollapsed) return new Set([...collapsed, ...paths]);
  return new Set([...collapsed].filter((path) => !paths.includes(path)));
}

export function useCollapsedFiles({
  diffData,
  resolvedSelectionKey,
  viewedFiles,
  hasLoadedInitialViewedFiles,
  toggleFileViewed,
  setFilesViewed,
  isFileScrolledPastContainerTop,
  scrollFileIntoDiffContainer,
}: UseCollapsedFilesOptions) {
  const [collapsedFiles, setCollapsedFiles] = useState<Set<string>>(new Set());
  const collapsedInitializedRef = useRef(false);

  useEffect(() => {
    collapsedInitializedRef.current = false;
  }, [diffData?.repositoryId, resolvedSelectionKey, diffData?.commit]);

  useEffect(() => {
    if (!collapsedInitializedRef.current && hasLoadedInitialViewedFiles) {
      setCollapsedFiles(new Set(viewedFiles));
      collapsedInitializedRef.current = true;
    }
  }, [viewedFiles, hasLoadedInitialViewedFiles]);

  const toggleFileReviewed = useCallback(
    async (filePath: string) => {
      if (!diffData) return;

      const file = diffData.files.find((f) => f.path === filePath);
      if (!file) return;

      const wasViewed = viewedFiles.has(filePath);
      const shouldScrollToHeader = !wasViewed && isFileScrolledPastContainerTop(filePath);
      await toggleFileViewed(filePath, file);

      setCollapsedFiles((prev) => withFiles(prev, [filePath], !wasViewed));
      if (shouldScrollToHeader) {
        setTimeout(() => scrollFileIntoDiffContainer(filePath), 100);
      }
    },
    [
      diffData,
      isFileScrolledPastContainerTop,
      scrollFileIntoDiffContainer,
      toggleFileViewed,
      viewedFiles,
    ],
  );

  const toggleFolderReviewed = useCallback(
    async (folderPath: string, reviewed: boolean) => {
      if (!diffData) return;

      const folderFiles = diffData.files.filter((file) => file.path.startsWith(`${folderPath}/`));
      if (folderFiles.length === 0) return;

      await setFilesViewed(folderFiles, reviewed);

      const paths = folderFiles.map((file) => file.path);
      setCollapsedFiles((prev) => withFiles(prev, paths, reviewed));
    },
    [diffData, setFilesViewed],
  );

  const toggleFileCollapsed = useCallback(
    (filePath: string) =>
      setCollapsedFiles((prev) => withFiles(prev, [filePath], !prev.has(filePath))),
    [],
  );

  const toggleAllFilesCollapsed = useCallback(
    (shouldCollapse: boolean) => {
      const all = diffData?.files.map((file) => file.path);
      if (all) setCollapsedFiles(new Set(shouldCollapse ? all : []));
    },
    [diffData],
  );

  return {
    collapsedFiles,
    toggleFileReviewed,
    toggleFolderReviewed,
    toggleFileCollapsed,
    toggleAllFilesCollapsed,
  };
}
