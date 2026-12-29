import type {
  BaseMode,
  ViewedFileRecord,
  DiffContextStorage,
  ViewedHashIndex,
  ViewedHashIndexEntry,
} from '@/types/diff';
import { normalizeBaseMode } from '@/utils/diffSelection';

const STORAGE_KEY_PREFIX = 'reins-storage-v1';
const VIEWED_INDEX_PREFIX = 'reins-viewed-index-v1';
const DEFAULT_REPO_ID = '__default__';
const MAX_VIEWED_INDEX_ENTRIES = 5000;
export const VIEWED_HASH_VERSION = 1;

const encode = (text: string) =>
  text.replaceAll(/[^a-zA-Z0-9-_]/g, (char) => `_${char.charCodeAt(0).toString(16)}_`);

function compositeKey(filePath: string, diffContentHash: string): string {
  return `${filePath} ${diffContentHash}`;
}

export type DiffContext = {
  baseCommitish: string;
  targetCommitish: string;
  currentCommitHash?: string;
  repositoryId?: string;
  baseMode?: BaseMode;
};

export class StorageService {
  private generateStorageKey(
    baseCommitish: string,
    targetCommitish: string,
    baseMode?: BaseMode,
  ): string {
    const baseKey = `${encode(baseCommitish)}-${encode(targetCommitish)}`;

    if (normalizeBaseMode(baseMode) === 'merge-base') {
      return `${baseKey}-merge-base`;
    }

    return baseKey;
  }

  private getFullStorageKey(repositoryId: string | undefined, key: string): string {
    if (repositoryId) {
      return `${STORAGE_KEY_PREFIX}/${repositoryId}/${key}`;
    }
    return `${STORAGE_KEY_PREFIX}/${key}`;
  }

  private normalizeCommitish(commitish: string, currentCommitHash?: string): string {
    if (commitish === '.' || commitish === 'working') {
      return 'WORKING';
    }
    if (commitish === 'staged') {
      return 'STAGED';
    }

    if ((commitish === 'HEAD' || commitish === '@') && currentCommitHash) {
      return currentCommitHash;
    }

    if (
      commitish.startsWith('@') ||
      commitish.includes('^') ||
      commitish.includes('~') ||
      commitish.includes('HEAD')
    ) {
      console.warn(
        `[StorageService] Cannot normalize symbolic ref '${commitish}' - may cause key collision. ` +
          `currentCommitHash=${currentCommitHash}`,
      );
    }

    return commitish;
  }

  private getStorageKey({
    baseCommitish,
    targetCommitish,
    currentCommitHash,
    repositoryId,
    baseMode,
  }: DiffContext): string {
    const normalizedBase = this.normalizeStorageBase(
      baseCommitish,
      targetCommitish,
      currentCommitHash,
    );
    const normalizedTarget = this.normalizeStorageTarget(targetCommitish, currentCommitHash);

    const key = this.generateStorageKey(normalizedBase, normalizedTarget, baseMode);
    return this.getFullStorageKey(repositoryId, key);
  }

  private getDiffContextData(context: DiffContext): DiffContextStorage | null {
    try {
      const key = this.getStorageKey(context);
      const data = localStorage.getItem(key);

      if (!data) return null;

      const parsed = JSON.parse(data) as DiffContextStorage;
      if (parsed.version === 2) {
        return parsed;
      }

      console.warn(`Unknown storage version: ${String((parsed as { version?: unknown }).version)}`);
      return null;
    } catch (error) {
      console.error('Error reading diff context data:', error);
      return null;
    }
  }

  private normalizeStorageBase(
    baseCommitish: string,
    targetCommitish: string,
    currentCommitHash?: string,
  ): string {
    if (targetCommitish === '.' || targetCommitish === 'working' || targetCommitish === 'staged') {
      return currentCommitHash || baseCommitish;
    }

    return this.normalizeCommitish(baseCommitish, currentCommitHash);
  }

  private normalizeStorageTarget(targetCommitish: string, currentCommitHash?: string): string {
    if (targetCommitish === '.' || targetCommitish === 'working') {
      return 'WORKING';
    }

    if (targetCommitish === 'staged') {
      return 'STAGED';
    }

    return this.normalizeCommitish(targetCommitish, currentCommitHash);
  }

  private saveDiffContextData(context: DiffContext, data: DiffContextStorage): void {
    const { baseCommitish, targetCommitish, baseMode } = context;
    try {
      const key = this.getStorageKey(context);
      const dataToSave: DiffContextStorage = {
        ...data,
        version: 2,
        baseCommitish,
        targetCommitish,
        baseMode,
        lastModifiedAt: new Date().toISOString(),
      };
      localStorage.setItem(key, JSON.stringify(dataToSave));
    } catch (error) {
      if (error instanceof DOMException && error.name === 'QuotaExceededError') {
        console.error('localStorage quota exceeded');
      } else {
        console.error('Error saving diff context data:', error);
      }
    }
  }

  getViewedFiles(context: DiffContext): ViewedFileRecord[] {
    const data = this.getDiffContextData(context);
    return data?.viewedFiles ?? [];
  }

  saveViewedFiles(context: DiffContext, files: ViewedFileRecord[]): void {
    const { baseCommitish, targetCommitish, baseMode } = context;
    const existingData = this.getDiffContextData(context);
    const now = new Date().toISOString();
    const data: DiffContextStorage = {
      version: 2,
      baseCommitish,
      targetCommitish,
      baseMode,
      createdAt: existingData?.createdAt ?? now,
      lastModifiedAt: now,
      viewedFiles: files,
    };

    this.saveDiffContextData(context, data);
  }

  private getViewedHashIndexKey(repositoryId: string | undefined): string {
    return `${VIEWED_INDEX_PREFIX}/${repositoryId ?? DEFAULT_REPO_ID}`;
  }

  getViewedHashIndex(repositoryId?: string): ViewedHashIndex {
    const empty: ViewedHashIndex = {
      version: 1,
      lastModifiedAt: new Date(0).toISOString(),
      entries: [],
    };
    try {
      const raw = localStorage.getItem(this.getViewedHashIndexKey(repositoryId));
      if (!raw) return empty;
      const parsed = JSON.parse(raw) as ViewedHashIndex;
      if (parsed.version !== 1 || !Array.isArray(parsed.entries)) return empty;
      return parsed;
    } catch (error) {
      console.error('Error reading viewed hash index:', error);
      return empty;
    }
  }

  private writeViewedHashIndex(repositoryId: string | undefined, index: ViewedHashIndex): void {
    try {
      localStorage.setItem(
        this.getViewedHashIndexKey(repositoryId),
        JSON.stringify({ ...index, lastModifiedAt: new Date().toISOString() }),
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === 'QuotaExceededError') {
        console.error('localStorage quota exceeded while writing viewed hash index');
      } else {
        console.error('Error saving viewed hash index:', error);
      }
    }
  }

  recordViewedHashes(repositoryId: string | undefined, entries: ViewedHashIndexEntry[]): void {
    if (entries.length === 0) return;
    const index = this.getViewedHashIndex(repositoryId);
    const byKey = new Map(
      index.entries.map((entry) => [compositeKey(entry.filePath, entry.diffContentHash), entry]),
    );
    for (const entry of entries) {
      byKey.set(compositeKey(entry.filePath, entry.diffContentHash), entry);
    }

    let next = Array.from(byKey.values());
    if (next.length > MAX_VIEWED_INDEX_ENTRIES) {
      next.sort((a, b) => (a.viewedAt < b.viewedAt ? 1 : -1));
      next = next.slice(0, MAX_VIEWED_INDEX_ENTRIES);
    }

    this.writeViewedHashIndex(repositoryId, {
      version: 1,
      lastModifiedAt: index.lastModifiedAt,
      entries: next,
    });
  }

  removeViewedHashes(
    repositoryId: string | undefined,
    entries: { filePath: string; diffContentHash: string }[],
  ): void {
    if (entries.length === 0) return;
    const index = this.getViewedHashIndex(repositoryId);
    const drop = new Set(
      entries.map((entry) => compositeKey(entry.filePath, entry.diffContentHash)),
    );
    const next = index.entries.filter(
      (entry) => !drop.has(compositeKey(entry.filePath, entry.diffContentHash)),
    );
    if (next.length === index.entries.length) return;

    this.writeViewedHashIndex(repositoryId, {
      version: 1,
      lastModifiedAt: index.lastModifiedAt,
      entries: next,
    });
  }

  clearViewedHashIndex(repositoryId?: string): void {
    try {
      localStorage.removeItem(this.getViewedHashIndexKey(repositoryId));
    } catch (error) {
      console.error('Error clearing viewed hash index:', error);
    }
  }
}

export const storageService = new StorageService();
