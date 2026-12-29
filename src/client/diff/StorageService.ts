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

const UNCOMMITTED_TARGETS = new Set(['.', 'working', 'staged']);

type ViewedHash = Pick<ViewedHashIndexEntry, 'filePath' | 'diffContentHash'>;

export type DiffContext = {
  baseCommitish: string;
  targetCommitish: string;
  currentCommitHash?: string;
  repositoryId?: string;
  baseMode?: BaseMode;
};

export class StorageService {
  private readContext(context: DiffContext): DiffContextStorage | null {
    const data = read(contextKey(context)) as DiffContextStorage | null;
    if (data === null || data.version !== 2) {
      return null;
    }
    return data;
  }

  getViewedFiles(context: DiffContext): ViewedFileRecord[] {
    const saved = this.readContext(context);
    if (saved === null) {
      return [];
    }
    return saved.viewedFiles;
  }

  saveViewedFiles(context: DiffContext, files: ViewedFileRecord[]): void {
    const now = new Date().toISOString();
    const saved = this.readContext(context);
    const createdAt = saved === null ? now : saved.createdAt;

    write(contextKey(context), {
      version: 2,
      baseCommitish: context.baseCommitish,
      targetCommitish: context.targetCommitish,
      baseMode: context.baseMode,
      createdAt,
      lastModifiedAt: now,
      viewedFiles: files,
    });
  }

  getViewedHashIndex(repositoryId?: string): ViewedHashIndex {
    const index = read(indexKey(repositoryId)) as ViewedHashIndex | null;
    if (index === null || index.version !== 1 || !Array.isArray(index.entries)) {
      return { version: 1, lastModifiedAt: new Date(0).toISOString(), entries: [] };
    }
    return index;
  }

  private saveHashes(repositoryId: string | undefined, entries: ViewedHashIndexEntry[]): void {
    const lastModifiedAt = new Date().toISOString();
    write(indexKey(repositoryId), { version: 1, lastModifiedAt, entries });
  }

  recordViewedHashes(repositoryId: string | undefined, entries: ViewedHashIndexEntry[]): void {
    if (entries.length === 0) {
      return;
    }

    const known = this.getViewedHashIndex(repositoryId).entries;
    const byKey = new Map([...known, ...entries].map((entry) => [hashKey(entry), entry]));
    this.saveHashes(repositoryId, newestEntries([...byKey.values()]));
  }

  removeViewedHashes(repositoryId: string | undefined, hashes: ViewedHash[]): void {
    const entries = this.getViewedHashIndex(repositoryId).entries;
    const removed = new Set(hashes.map(hashKey));
    const kept = entries.filter((entry) => !removed.has(hashKey(entry)));
    if (kept.length < entries.length) {
      this.saveHashes(repositoryId, kept);
    }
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

function contextKey(context: DiffContext): string {
  const base = encode(normalizeBase(context));
  const target = encode(normalizeCommitish(context.targetCommitish, context.currentCommitHash));
  const key = `${storageScope(context.repositoryId)}/${base}-${target}`;

  if (normalizeBaseMode(context.baseMode) === 'merge-base') {
    return `${key}-merge-base`;
  }
  return key;
}

function storageScope(repositoryId: string | undefined): string {
  if (repositoryId) {
    return `${STORAGE_KEY_PREFIX}/${repositoryId}`;
  }
  return STORAGE_KEY_PREFIX;
}

function normalizeBase(context: DiffContext): string {
  const isUncommitted = UNCOMMITTED_TARGETS.has(context.targetCommitish);
  if (isUncommitted) {
    return context.currentCommitHash || context.baseCommitish;
  }
  return normalizeCommitish(context.baseCommitish, context.currentCommitHash);
}

function normalizeCommitish(commitish: string, currentCommitHash?: string): string {
  if (commitish === '.' || commitish === 'working') {
    return 'WORKING';
  }
  if (commitish === 'staged') {
    return 'STAGED';
  }

  const isHead = commitish === 'HEAD' || commitish === '@';
  if (isHead && currentCommitHash) {
    return currentCommitHash;
  }

  const isSymbolic = commitish.startsWith('@') || /\^|~|HEAD/.test(commitish);
  if (isSymbolic) {
    console.warn(
      `[StorageService] Cannot normalize symbolic ref '${commitish}' - may cause key collision. currentCommitHash=${currentCommitHash}`,
    );
  }
  return commitish;
}

function encode(text: string): string {
  return text.replaceAll(/[^a-zA-Z0-9-_]/g, (char) => `_${char.charCodeAt(0).toString(16)}_`);
}

function indexKey(repositoryId = DEFAULT_REPO_ID): string {
  return `${VIEWED_INDEX_PREFIX}/${repositoryId}`;
}

function hashKey(hash: ViewedHash): string {
  return `${hash.filePath} ${hash.diffContentHash}`;
}

function newestEntries(entries: ViewedHashIndexEntry[]): ViewedHashIndexEntry[] {
  if (entries.length <= MAX_VIEWED_INDEX_ENTRIES) {
    return entries;
  }
  return entries
    .toSorted((a, b) => (a.viewedAt < b.viewedAt ? 1 : -1))
    .slice(0, MAX_VIEWED_INDEX_ENTRIES);
}

function read(key: string): unknown {
  try {
    const saved = localStorage.getItem(key);
    if (saved === null) {
      return null;
    }
    return JSON.parse(saved);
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
