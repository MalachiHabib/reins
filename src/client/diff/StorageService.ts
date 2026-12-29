import type {
  BaseMode,
  DiffContextStorage,
  ViewedFileRecord,
  ViewedHashIndex,
  ViewedHashIndexEntry,
} from '@/types/diff';
import { normalizeBaseMode } from '@/utils/diffSelection';

const STORAGE_KEY_PREFIX = 'reins-storage-v1';
const VIEWED_INDEX_PREFIX = 'reins-viewed-index-v1';
const DEFAULT_REPO_ID = '__default__';
const MAX_VIEWED_INDEX_ENTRIES = 5000;
export const VIEWED_HASH_VERSION = 1;

type ViewedHash = Pick<ViewedHashIndexEntry, 'filePath' | 'diffContentHash'>;

export type DiffContext = {
  baseCommitish: string;
  targetCommitish: string;
  currentCommitHash?: string;
  repositoryId?: string;
  baseMode?: BaseMode;
};

const encode = (text: string) =>
  text.replaceAll(/[^a-zA-Z0-9-_]/g, (char) => `_${char.charCodeAt(0).toString(16)}_`);

const hashKey = ({ filePath, diffContentHash }: ViewedHash) => `${filePath} ${diffContentHash}`;

const indexKey = (repositoryId = DEFAULT_REPO_ID) => `${VIEWED_INDEX_PREFIX}/${repositoryId}`;

function normalizeCommitish(commitish: string, currentCommitHash?: string): string {
  if (commitish === '.' || commitish === 'working') return 'WORKING';
  if (commitish === 'staged') return 'STAGED';
  if ((commitish === 'HEAD' || commitish === '@') && currentCommitHash) return currentCommitHash;
  if (commitish.startsWith('@') || /\^|~|HEAD/.test(commitish)) {
    console.warn(
      `[StorageService] Cannot normalize symbolic ref '${commitish}' - may cause key collision. ` +
        `currentCommitHash=${currentCommitHash}`,
    );
  }
  return commitish;
}

function contextKey(context: DiffContext): string {
  const { baseCommitish, targetCommitish, currentCommitHash, repositoryId, baseMode } = context;
  const isUncommitted = ['.', 'working', 'staged'].includes(targetCommitish);
  const base = isUncommitted
    ? currentCommitHash || baseCommitish
    : normalizeCommitish(baseCommitish, currentCommitHash);
  const target = normalizeCommitish(targetCommitish, currentCommitHash);
  const suffix = normalizeBaseMode(baseMode) === 'merge-base' ? '-merge-base' : '';
  const scope = repositoryId ? `${STORAGE_KEY_PREFIX}/${repositoryId}` : STORAGE_KEY_PREFIX;
  return `${scope}/${encode(base)}-${encode(target)}${suffix}`;
}

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch (error) {
    console.error(`Could not read ${key} from localStorage:`, error);
    return null;
  }
}

function write(key: string, value: DiffContextStorage | ViewedHashIndex): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.error(`Could not save ${key} to localStorage:`, error);
  }
}

export class StorageService {
  private readContext(context: DiffContext): DiffContextStorage | null {
    const data = read(contextKey(context)) as DiffContextStorage | null;
    return data?.version === 2 ? data : null;
  }

  getViewedFiles(context: DiffContext): ViewedFileRecord[] {
    return this.readContext(context)?.viewedFiles ?? [];
  }

  saveViewedFiles(context: DiffContext, files: ViewedFileRecord[]): void {
    const { baseCommitish, targetCommitish, baseMode } = context;
    const now = new Date().toISOString();
    write(contextKey(context), {
      version: 2,
      baseCommitish,
      targetCommitish,
      baseMode,
      createdAt: this.readContext(context)?.createdAt ?? now,
      lastModifiedAt: now,
      viewedFiles: files,
    });
  }

  getViewedHashIndex(repositoryId?: string): ViewedHashIndex {
    const index = read(indexKey(repositoryId)) as ViewedHashIndex | null;
    if (index?.version === 1 && Array.isArray(index.entries)) return index;
    return { version: 1, lastModifiedAt: new Date(0).toISOString(), entries: [] };
  }

  private saveHashes(repositoryId: string | undefined, entries: ViewedHashIndexEntry[]): void {
    const lastModifiedAt = new Date().toISOString();
    write(indexKey(repositoryId), { version: 1, lastModifiedAt, entries });
  }

  recordViewedHashes(repositoryId: string | undefined, entries: ViewedHashIndexEntry[]): void {
    if (entries.length === 0) return;
    const known = this.getViewedHashIndex(repositoryId).entries;
    const byKey = new Map([...known, ...entries].map((entry) => [hashKey(entry), entry]));
    const all = [...byKey.values()];
    const newest =
      all.length > MAX_VIEWED_INDEX_ENTRIES
        ? all
            .toSorted((a, b) => (a.viewedAt < b.viewedAt ? 1 : -1))
            .slice(0, MAX_VIEWED_INDEX_ENTRIES)
        : all;
    this.saveHashes(repositoryId, newest);
  }

  removeViewedHashes(repositoryId: string | undefined, hashes: ViewedHash[]): void {
    const { entries } = this.getViewedHashIndex(repositoryId);
    const removed = new Set(hashes.map(hashKey));
    const kept = entries.filter((entry) => !removed.has(hashKey(entry)));
    if (kept.length < entries.length) this.saveHashes(repositoryId, kept);
  }

  clearViewedHashIndex(repositoryId?: string): void {
    try {
      localStorage.removeItem(indexKey(repositoryId));
    } catch (error) {
      console.error('Error clearing viewed hash index:', error);
    }
  }
}

export const storageService = new StorageService();
