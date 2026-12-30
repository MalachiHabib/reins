import { useState, useEffect, useCallback, useMemo } from 'react';

import type { ViewedFileRecord, DiffFile } from '@/types/diff';
import { getDiffSelectionKey } from '@/utils/diffSelection';
import {
  type DiffContext,
  storageService,
  VIEWED_HASH_VERSION,
} from '@/client/diff/StorageService';
import { matchesAutoViewedPatterns } from '@/client/diff/autoViewedPatterns';
import { generateDiffHash, getDiffContentForHashing } from '@/client/diff/diffUtils';

const hashDiffFile = (file: DiffFile) => generateDiffHash(getDiffContentForHashing(file));

async function hashFiles(files: DiffFile[]): Promise<Map<string, string>> {
  const hashByPath = new Map<string, string>();
  await Promise.all(
    files.map(async (file) => {
      try {
        hashByPath.set(file.path, await hashDiffFile(file));
      } catch (err) {
        console.error('Failed to generate hash for file:', file.path, err);
      }
    }),
  );
  return hashByPath;
}

const indexKey = (filePath: string, hash: string) => `${filePath} ${hash}`;

async function compareWithIndex(
  files: DiffFile[],
  viewedPaths: ReadonlySet<string>,
  autoViewedPatterns: string[],
  repositoryId: string | undefined,
) {
  const hashByPath = await hashFiles(files);
  const indexed = storageService
    .getViewedHashIndex(repositoryId)
    .entries.filter((entry) => entry.hashVersion === VIEWED_HASH_VERSION);
  const viewedAtByKey = new Map(
    indexed.map((entry) => [indexKey(entry.filePath, entry.diffContentHash), entry.viewedAt]),
  );
  const indexedPaths = new Set(indexed.map((entry) => entry.filePath));
  const isAutoViewed = (file: DiffFile) =>
    file.isGenerated ||
    file.status === 'deleted' ||
    matchesAutoViewedPatterns(file.path, autoViewedPatterns);

  const automatic: ViewedFileRecord[] = [];
  const seenBefore: ViewedFileRecord[] = [];
  const changed = new Set<string>();
  for (const file of files) {
    const hash = hashByPath.get(file.path);
    if (!hash || viewedPaths.has(file.path)) {
      continue;
    }

    const record = { filePath: file.path, diffContentHash: hash };
    const viewedAt = viewedAtByKey.get(indexKey(file.path, hash));
    if (isAutoViewed(file)) {
      automatic.push({ ...record, viewedAt: new Date().toISOString() });
    } else if (viewedAt !== undefined) {
      seenBefore.push({ ...record, viewedAt });
    } else if (indexedPaths.has(file.path)) {
      changed.add(file.path);
    }
  }
  return { additions: [...automatic, ...seenBefore], changed };
}

type UseViewedFilesOptions = Partial<DiffContext> & {
  initialFiles?: DiffFile[];
  autoViewedPatterns?: string[];
};

export function useViewedFiles({
  baseCommitish,
  targetCommitish,
  currentCommitHash,
  repositoryId,
  baseMode,
  initialFiles = [],
  autoViewedPatterns = [],
}: UseViewedFilesOptions) {
  const [viewedFileRecords, setViewedFileRecords] = useState<ViewedFileRecord[]>([]);
  const [loadedViewedFilesKey, setLoadedViewedFilesKey] = useState<string | null>(null);
  const [changedSinceViewedFiles, setChangedSinceViewedFiles] = useState<Set<string>>(new Set());
  const viewedFilesKey =
    baseCommitish && targetCommitish
      ? `${repositoryId ?? 'default'}:${getDiffSelectionKey({
          baseCommitish,
          targetCommitish,
          baseMode,
        })}:${currentCommitHash ?? 'no-commit'}`
      : null;
  const hasLoadedInitialViewedFiles =
    viewedFilesKey !== null && loadedViewedFilesKey === viewedFilesKey;

  useEffect(() => {
    if (!baseCommitish || !targetCommitish || !viewedFilesKey) {
      return;
    }

    let cancelled = false;

    const context = {
      baseCommitish,
      targetCommitish,
      currentCommitHash,
      repositoryId,
      baseMode,
    };
    const loadedFiles = storageService.getViewedFiles(context);

    const processAutoCollapsedFiles = async () => {
      const viewedPaths = new Set(loadedFiles.map((f) => f.filePath));
      const { additions, changed } =
        initialFiles.length > 0
          ? await compareWithIndex(initialFiles, viewedPaths, autoViewedPatterns, repositoryId)
          : { additions: [], changed: new Set<string>() };
      const records = [...loadedFiles, ...additions];
      if (additions.length > 0) {
        storageService.saveViewedFiles(context, records);
      }
      if (cancelled) {
        return;
      }

      setChangedSinceViewedFiles(changed);
      setViewedFileRecords(records);
      setLoadedViewedFilesKey(viewedFilesKey);
    };

    void processAutoCollapsedFiles();
    return () => {
      cancelled = true;
    };
    // oxlint-disable-next-line react/exhaustive-deps
  }, [baseCommitish, targetCommitish, currentCommitHash, repositoryId, viewedFilesKey, baseMode]);

  const saveViewedFiles = useCallback(
    (records: ViewedFileRecord[]) => {
      if (!baseCommitish || !targetCommitish) {
        return;
      }
      storageService.saveViewedFiles(
        { baseCommitish, targetCommitish, currentCommitHash, repositoryId, baseMode },
        records,
      );
      setViewedFileRecords(records);
    },
    [baseCommitish, targetCommitish, currentCommitHash, repositoryId, baseMode],
  );

  const viewedFiles = useMemo(
    () => new Set(viewedFileRecords.map((record) => record.filePath)),
    [viewedFileRecords],
  );

  const markViewed = useCallback(
    async (files: DiffFile[]): Promise<void> => {
      const unviewed = files.filter((file) => !viewedFiles.has(file.path));
      if (unviewed.length === 0) {
        return;
      }

      const viewedAt = new Date().toISOString();
      const added = await Promise.all(unviewed.map((file) => toViewedRecord(file, viewedAt)));
      saveViewedFiles([...viewedFileRecords, ...added]);
      storageService.recordViewedHashes(
        repositoryId,
        added.map((record) => ({ ...record, hashVersion: VIEWED_HASH_VERSION })),
      );
    },
    [viewedFileRecords, viewedFiles, saveViewedFiles, repositoryId],
  );

  const markUnviewed = useCallback(
    (files: DiffFile[]): void => {
      const paths = new Set(files.map((file) => file.path));
      const removed = viewedFileRecords.filter((record) => paths.has(record.filePath));
      if (removed.length === 0) {
        return;
      }

      saveViewedFiles(viewedFileRecords.filter((record) => !paths.has(record.filePath)));
      storageService.removeViewedHashes(
        repositoryId,
        removed.map((record) => ({
          filePath: record.filePath,
          diffContentHash: record.diffContentHash,
        })),
      );
    },
    [viewedFileRecords, saveViewedFiles, repositoryId],
  );

  const setFilesViewed = useCallback(
    async (files: DiffFile[], isViewed: boolean): Promise<void> => {
      if (isViewed) {
        await markViewed(files);
      } else {
        markUnviewed(files);
      }
    },
    [markViewed, markUnviewed],
  );

  const toggleFileViewed = useCallback(
    (filePath: string, file: DiffFile) => setFilesViewed([file], !viewedFiles.has(filePath)),
    [setFilesViewed, viewedFiles],
  );

  const clearViewedFiles = useCallback(() => {
    saveViewedFiles([]);
    setChangedSinceViewedFiles(new Set());
    storageService.clearViewedHashIndex(repositoryId);
  }, [saveViewedFiles, repositoryId]);

  return {
    viewedFiles,
    changedSinceViewedFiles,
    hasLoadedInitialViewedFiles,
    toggleFileViewed,
    setFilesViewed,
    clearViewedFiles,
  };
}

async function toViewedRecord(file: DiffFile, viewedAt: string): Promise<ViewedFileRecord> {
  const diffContentHash = await hashDiffFile(file);
  return { filePath: file.path, viewedAt, diffContentHash };
}
