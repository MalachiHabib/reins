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

const revisionKeyOf = (diff: DiffResponse) =>
  `${diff.requestedBaseCommitish ?? ''}:${diff.requestedTargetCommitish ?? ''}:${diff.requestedBaseMode ?? 'direct'}`;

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

  const revisionKey = diffData && revisionKeyOf(diffData);
  const renderedRevisionKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (renderedRevisionKeyRef.current === revisionKey) return;
    renderedRevisionKeyRef.current = revisionKey;
    const first = diffData?.files.slice(0, INITIAL_RENDERED_FILE_COUNT) ?? [];
    setRenderedFilePaths(new Set(first.map((file) => file.path)));
  }, [diffData, revisionKey]);

  const renderFiles = useCallback((paths: string[]) => {
    setRenderedFilePaths((prev) =>
      paths.every((path) => prev.has(path)) ? prev : new Set([...prev, ...paths]),
    );
  }, []);

  const ensureFileRendered = useCallback(
    (filePath: string) => renderFiles([filePath]),
    [renderFiles],
  );

  const ensureFilesRenderedUpTo = useCallback(
    (filePath: string) => {
      const paths = diffData?.files.map((file) => file.path) ?? [];
      renderFiles(paths.slice(0, paths.indexOf(filePath) + 1));
    },
    [diffData, renderFiles],
  );

  const registerLazyFileContainer = useCallback((filePath: string, node: HTMLDivElement | null) => {
    const previousNode = fileNodesRef.current.get(filePath);
    if (previousNode) observerRef.current?.unobserve(previousNode);
    if (!node) {
      fileNodesRef.current.delete(filePath);
      return;
    }
    fileNodesRef.current.set(filePath, node);
    if (!renderedFilePathsRef.current.has(filePath)) observerRef.current?.observe(node);
  }, []);

  useEffect(() => {
    if (!diffData) return undefined;

    const observer = new IntersectionObserver(
      (entries) =>
        renderFiles(
          entries.flatMap(({ isIntersecting, target }) =>
            isIntersecting ? ((target as HTMLElement).dataset.filePath ?? []) : [],
          ),
        ),
      { root: diffScrollContainerRef.current, rootMargin: LAZY_RENDER_ROOT_MARGIN },
    );
    observerRef.current = observer;
    fileNodesRef.current.forEach((node, filePath) => {
      if (!renderedFilePathsRef.current.has(filePath)) observer.observe(node);
    });

    return () => {
      observer.disconnect();
      observerRef.current = null;
    };
  }, [diffData, diffScrollContainerRef, renderFiles]);

  const distanceFromTop = useCallback(
    (filePath: string) => {
      const container = diffScrollContainerRef.current?.getBoundingClientRect();
      const file = document.getElementById(getFileElementId(filePath))?.getBoundingClientRect();
      return container && file && file.top - container.top;
    },
    [diffScrollContainerRef],
  );

  const isFileScrolledPastContainerTop = useCallback(
    (filePath: string) => (distanceFromTop(filePath) ?? 0) < -1,
    [distanceFromTop],
  );

  const scrollFileIntoDiffContainer = useCallback(
    (filePath: string) => {
      ensureFilesRenderedUpTo(filePath);

      const paths = diffData?.files.map((file) => file.path) ?? [];
      const above = paths.slice(0, Math.max(0, paths.indexOf(filePath)));
      const sectionIds = [...above, filePath].map(getFileElementId);
      const areSectionsReady = () =>
        sectionIds.every((id) => document.getElementById(id)?.dataset.rendered === 'true');

      const request = ++scrollRequestRef.current;
      const isCurrent = () => scrollRequestRef.current === request;
      const scrollToFile = () => {
        const container = diffScrollContainerRef.current;
        const distance = distanceFromTop(filePath);
        if (!container || distance === undefined) return false;
        container.scrollTo({ top: Math.max(0, container.scrollTop + distance) });
        return true;
      };

      const attemptScroll = (retries: number) => {
        requestAnimationFrame(() => {
          if (!isCurrent()) return;
          if (areSectionsReady() && scrollToFile()) {
            window.setTimeout(() => {
              if (isCurrent()) scrollToFile();
            }, SIDEBAR_SCROLL_CORRECTION_DELAY_MS);
          } else if (retries > 0) {
            attemptScroll(retries - 1);
          }
        });
      };
      attemptScroll(SIDEBAR_SCROLL_MAX_ATTEMPTS);
    },
    [diffData, diffScrollContainerRef, distanceFromTop, ensureFilesRenderedUpTo],
  );

  useEffect(() => {
    if (!diffData || diffData.targetCommitish === 'stdin') return;
    const ref = diffData.targetCommitish || 'HEAD';
    const markGenerated = (path: string) =>
      setDiffData((prev) => {
        if (!prev || revisionKeyOf(prev) !== revisionKeyOf(diffData)) return prev;
        const files = prev.files.map((file) =>
          file.path === path ? { ...file, isGenerated: true } : file,
        );
        return { ...prev, files };
      });

    for (const { path, isGenerated, status } of diffData.files) {
      if (!renderedFilePaths.has(path) || isGenerated !== false || status === 'deleted') continue;
      queryClient
        .fetchQuery({
          queryKey: ['generated', review, path, ref],
          queryFn: () => fileService.isGenerated(review, path, ref),
          gcTime: Infinity,
          meta: { isQuiet: true },
        })
        .then((found) => found && markGenerated(path))
        .catch(() => {});
    }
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
