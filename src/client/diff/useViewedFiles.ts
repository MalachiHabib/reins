import { useState, useEffect, useCallback, useMemo } from 'react';

import type { ViewedFileRecord, DiffFile, ViewedHashIndexEntry } from '@/types/diff';
import { getDiffSelectionKey } from '@/utils/diffSelection';
import {
  type DiffContext,
  storageService,
  VIEWED_HASH_VERSION,
} from '@/client/diff/StorageService';
import { matchesAutoViewedPatterns } from '@/client/diff/autoViewedPatterns';
import { generateDiffHash, getDiffContentForHashing } from '@/client/diff/diffUtils';

type UseViewedFilesReturn = {
  viewedFiles: Set<string>;
  changedSinceViewedFiles: Set<string>;
  hasLoadedInitialViewedFiles: boolean;
  toggleFileViewed: (filePath: string, diffFile: DiffFile) => Promise<void>;
  setFilesViewed: (diffFiles: DiffFile[], viewed: boolean) => Promise<void>;
  clearViewedFiles: () => void;
};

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
    if (!hash || viewedPaths.has(file.path)) continue;

    const record = { filePath: file.path, diffContentHash: hash };
    const viewedAt = viewedAtByKey.get(indexKey(file.path, hash));
    if (isAutoViewed(file)) automatic.push({ ...record, viewedAt: new Date().toISOString() });
    else if (viewedAt !== undefined) seenBefore.push({ ...record, viewedAt });
    else if (indexedPaths.has(file.path)) changed.add(file.path);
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
}: UseViewedFilesOptions): UseViewedFilesReturn {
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
    if (!baseCommitish || !targetCommitish || !viewedFilesKey) return;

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
      if (additions.length > 0) storageService.saveViewedFiles(context, records);
      if (cancelled) return;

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
    (newRecords: ViewedFileRecord[]) => {
      if (!baseCommitish || !targetCommitish) return;

      storageService.saveViewedFiles(
        { baseCommitish, targetCommitish, currentCommitHash, repositoryId, baseMode },
        newRecords,
      );
      setViewedFileRecords(newRecords);
    },
    [baseCommitish, targetCommitish, currentCommitHash, repositoryId, baseMode],
  );

  const viewedFiles = useMemo(
    () => new Set(viewedFileRecords.map((record) => record.filePath)),
    [viewedFileRecords],
  );

  const getViewedFileRecord = useCallback(
    (filePath: string): ViewedFileRecord | undefined =>
      viewedFileRecords.find((record) => record.filePath === filePath),
    [viewedFileRecords],
  );

  const toggleFileViewed = useCallback(
    async (filePath: string, diffFile: DiffFile): Promise<void> => {
      const existingRecord = getViewedFileRecord(filePath);

      if (existingRecord) {
        const newRecords = viewedFileRecords.filter((r) => r.filePath !== filePath);
        saveViewedFiles(newRecords);
        storageService.removeViewedHashes(repositoryId, [
          { filePath, diffContentHash: existingRecord.diffContentHash },
        ]);
      } else {
        const hash = await hashDiffFile(diffFile);
        const viewedAt = new Date().toISOString();
        const newRecord: ViewedFileRecord = {
          filePath,
          viewedAt,
          diffContentHash: hash,
        };

        const newRecords = [...viewedFileRecords, newRecord];
        saveViewedFiles(newRecords);

        const indexEntry: ViewedHashIndexEntry = {
          filePath,
          diffContentHash: hash,
          hashVersion: VIEWED_HASH_VERSION,
          viewedAt,
        };
        storageService.recordViewedHashes(repositoryId, [indexEntry]);
      }
    },
    [viewedFileRecords, getViewedFileRecord, saveViewedFiles, repositoryId],
  );

  const setFilesViewed = useCallback(
    async (diffFiles: DiffFile[], viewed: boolean): Promise<void> => {
      if (viewed) {
        const filesToAdd = diffFiles.filter((file) => !getViewedFileRecord(file.path));
        if (filesToAdd.length === 0) return;

        const viewedAt = new Date().toISOString();
        const addedRecords: ViewedFileRecord[] = await Promise.all(
          filesToAdd.map(async (file) => ({
            filePath: file.path,
            viewedAt,
            diffContentHash: await hashDiffFile(file),
          })),
        );

        saveViewedFiles([...viewedFileRecords, ...addedRecords]);
        storageService.recordViewedHashes(
          repositoryId,
          addedRecords.map((record) => ({
            filePath: record.filePath,
            diffContentHash: record.diffContentHash,
            hashVersion: VIEWED_HASH_VERSION,
            viewedAt: record.viewedAt,
          })),
        );
      } else {
        const pathsToRemove = new Set(diffFiles.map((file) => file.path));
        const removedRecords = viewedFileRecords.filter((record) =>
          pathsToRemove.has(record.filePath),
        );
        if (removedRecords.length === 0) return;

        saveViewedFiles(viewedFileRecords.filter((record) => !pathsToRemove.has(record.filePath)));
        storageService.removeViewedHashes(
          repositoryId,
          removedRecords.map((record) => ({
            filePath: record.filePath,
            diffContentHash: record.diffContentHash,
          })),
        );
      }
    },
    [viewedFileRecords, getViewedFileRecord, saveViewedFiles, repositoryId],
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
