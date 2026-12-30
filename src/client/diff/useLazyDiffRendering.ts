import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { DiffResponse } from '@/types/diff';
import { getFileElementId } from '@/client/shared/domUtils';
import { fileService } from '@/client/api/fileService';
import { useReviewAddress } from '@/client/page/ReviewAddressContext';

const INITIAL_RENDERED_FILE_COUNT = 8;
const LAZY_RENDER_ROOT_MARGIN = '1200px 0px';
const SIDEBAR_SCROLL_MAX_ATTEMPTS = 60;
const SIDEBAR_SCROLL_CORRECTION_DELAY_MS = 180;

type UseLazyDiffRenderingOptions = {
  diffData: DiffResponse | null;
  diffScrollContainerRef: React.RefObject<HTMLElement | null>;
  setDiffData: (update: (previous: DiffResponse | null) => DiffResponse | null) => void;
};

export function useLazyDiffRendering({
  diffData,
  diffScrollContainerRef,
  setDiffData,
}: UseLazyDiffRenderingOptions) {
  const review = useReviewAddress();
  const queryClient = useQueryClient();
  const [renderedFilePaths, setRenderedFilePaths] = useState<Set<string>>(new Set());
  const renderedFilePathsRef = useRef(renderedFilePaths);
  renderedFilePathsRef.current = renderedFilePaths;
  const observerRef = useRef<IntersectionObserver | null>(null);
  const fileNodesRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const scrollRequestRef = useRef(0);

  const revisionKey = diffData === null ? null : revisionKeyOf(diffData);
  const renderedRevisionKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (renderedRevisionKeyRef.current === revisionKey) {
      return;
    }
    renderedRevisionKeyRef.current = revisionKey;
    const firstPaths = pathsIn(diffData).slice(0, INITIAL_RENDERED_FILE_COUNT);
    setRenderedFilePaths(new Set(firstPaths));
  }, [diffData, revisionKey]);

  const renderFiles = useCallback((paths: string[]) => {
    setRenderedFilePaths((prev) => {
      const isAlreadyRendered = paths.every((path) => prev.has(path));
      if (isAlreadyRendered) {
        return prev;
      }
      return new Set([...prev, ...paths]);
    });
  }, []);

  const ensureFileRendered = useCallback(
    (filePath: string) => renderFiles([filePath]),
    [renderFiles],
  );

  const ensureFilesRenderedUpTo = useCallback(
    (filePath: string) => {
      const paths = pathsIn(diffData);
      renderFiles(paths.slice(0, paths.indexOf(filePath) + 1));
    },
    [diffData, renderFiles],
  );

  const registerLazyFileContainer = useCallback((filePath: string, node: HTMLDivElement | null) => {
    const previousNode = fileNodesRef.current.get(filePath);
    if (previousNode) {
      observerRef.current?.unobserve(previousNode);
    }
    if (!node) {
      fileNodesRef.current.delete(filePath);
      return;
    }
    fileNodesRef.current.set(filePath, node);
    if (!renderedFilePathsRef.current.has(filePath)) {
      observerRef.current?.observe(node);
    }
  }, []);

  useEffect(() => {
    if (!diffData) {
      return undefined;
    }

    function handleIntersect(entries: IntersectionObserverEntry[]): void {
      const paths = entries
        .filter((entry) => entry.isIntersecting)
        .map((entry) => (entry.target as HTMLElement).dataset.filePath)
        .filter((path) => path !== undefined);
      renderFiles(paths);
    }

    const observer = new IntersectionObserver(handleIntersect, {
      root: diffScrollContainerRef.current,
      rootMargin: LAZY_RENDER_ROOT_MARGIN,
    });
    observerRef.current = observer;
    fileNodesRef.current.forEach((node, filePath) => {
      if (!renderedFilePathsRef.current.has(filePath)) {
        observer.observe(node);
      }
    });

    return () => {
      observer.disconnect();
      observerRef.current = null;
    };
  }, [diffData, diffScrollContainerRef, renderFiles]);

  const distanceFromTop = useCallback(
    (filePath: string): number | null => {
      const container = diffScrollContainerRef.current;
      const file = document.getElementById(getFileElementId(filePath));
      if (container === null || file === null) {
        return null;
      }
      return file.getBoundingClientRect().top - container.getBoundingClientRect().top;
    },
    [diffScrollContainerRef],
  );

  const isFileScrolledPastContainerTop = useCallback(
    (filePath: string) => {
      const distance = distanceFromTop(filePath);
      return distance !== null && distance < -1;
    },
    [distanceFromTop],
  );

  const scrollFileIntoDiffContainer = useCallback(
    (filePath: string) => {
      ensureFilesRenderedUpTo(filePath);

      const paths = pathsIn(diffData);
      const above = paths.slice(0, Math.max(0, paths.indexOf(filePath)));
      const sectionIds = [...above, filePath].map(getFileElementId);
      scrollRequestRef.current += 1;
      const request = scrollRequestRef.current;

      function isCurrent(): boolean {
        return scrollRequestRef.current === request;
      }

      function scrollToFile(): boolean {
        const container = diffScrollContainerRef.current;
        const distance = distanceFromTop(filePath);
        if (container === null || distance === null) {
          return false;
        }
        container.scrollTo({ top: Math.max(0, container.scrollTop + distance) });
        return true;
      }

      function correctScroll(): void {
        if (isCurrent()) {
          scrollToFile();
        }
      }

      function attemptScroll(retries: number): void {
        requestAnimationFrame(() => {
          if (!isCurrent()) {
            return;
          }

          const hasScrolled = areSectionsReady(sectionIds) && scrollToFile();
          if (hasScrolled) {
            window.setTimeout(correctScroll, SIDEBAR_SCROLL_CORRECTION_DELAY_MS);
            return;
          }
          if (retries > 0) {
            attemptScroll(retries - 1);
          }
        });
      }
      attemptScroll(SIDEBAR_SCROLL_MAX_ATTEMPTS);
    },
    [diffData, diffScrollContainerRef, distanceFromTop, ensureFilesRenderedUpTo],
  );

  useEffect(() => {
    if (!diffData || diffData.targetCommitish === 'stdin') {
      return;
    }

    const ref = diffData.targetCommitish || 'HEAD';
    const revision = revisionKeyOf(diffData);

    function markGenerated(path: string): void {
      setDiffData((prev) => {
        if (!prev || revisionKeyOf(prev) !== revision) {
          return prev;
        }
        return withGeneratedFile(prev, path);
      });
    }

    const unchecked = diffData.files.filter(
      (file) =>
        renderedFilePaths.has(file.path) && file.isGenerated === false && file.status !== 'deleted',
    );
    unchecked.forEach((file) => {
      queryClient
        .fetchQuery({
          queryKey: ['generated', review, file.path, ref],
          queryFn: () => fileService.isGenerated(review, file.path, ref),
          gcTime: Infinity,
          meta: { isQuiet: true },
        })
        .then((isGenerated) => {
          if (isGenerated) {
            markGenerated(file.path);
          }
        })
        .catch(() => {});
    });
  }, [diffData, renderedFilePaths, setDiffData, queryClient, review]);

  return {
    renderedFilePaths,
    ensureFileRendered,
    ensureFilesRenderedUpTo,
    registerLazyFileContainer,
    scrollFileIntoDiffContainer,
    isFileScrolledPastContainerTop,
  };
}

function revisionKeyOf(diff: DiffResponse): string {
  const base = diff.requestedBaseCommitish || '';
  const target = diff.requestedTargetCommitish || '';
  const mode = diff.requestedBaseMode || 'direct';
  return `${base}:${target}:${mode}`;
}

function pathsIn(diff: DiffResponse | null): string[] {
  if (diff === null) {
    return [];
  }
  return diff.files.map((file) => file.path);
}

function areSectionsReady(sectionIds: string[]): boolean {
  return sectionIds.every((id) => {
    const section = document.getElementById(id);
    return section !== null && section.dataset.rendered === 'true';
  });
}

function withGeneratedFile(diff: DiffResponse, path: string): DiffResponse {
  const files = diff.files.map((file) => {
    if (file.path === path) {
      return { ...file, isGenerated: true };
    }
    return file;
  });
  return { ...diff, files };
}
