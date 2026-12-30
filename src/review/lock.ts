import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const PAUSE_MS = 20;
const ATTEMPTS = 1000;
const ABANDONED_AFTER_MS = 60_000;

export function withLock<T>(file: string, action: () => T): T {
  takeLock(file);
  try {
    return action();
  } finally {
    rmSync(file, { force: true });
  }
}

function takeLock(file: string): void {
  mkdirSync(dirname(file), { recursive: true });
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    if (create(file)) {
      return;
    }
    if (isAbandoned(file)) {
      clearAbandoned(file);
    } else {
      pause();
    }
  }
  throw new Error(`Another reins command is using this review. If none is running, delete ${file}`);
}

function create(file: string): boolean {
  try {
    writeFileSync(file, String(process.pid), { flag: 'wx' });
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      return false;
    }
    throw error;
  }
}

function clearAbandoned(file: string): void {
  const guard = `${file}.clearing`;
  if (!create(guard)) {
    if (isAbandoned(guard)) {
      rmSync(guard, { force: true });
    }
    return;
  }
  try {
    if (isAbandoned(file)) {
      rmSync(file, { force: true });
    }
  } finally {
    rmSync(guard, { force: true });
  }
}

function isAbandoned(file: string): boolean {
  const stats = statSync(file, { throwIfNoEntry: false });
  if (!stats) {
    return false;
  }
  return Date.now() - stats.mtimeMs > ABANDONED_AFTER_MS || !isRunning(ownerOf(file));
}

function ownerOf(file: string): number | undefined {
  try {
    return Number(readFileSync(file, 'utf8')) || undefined;
  } catch {
    return undefined;
  }
}

function isRunning(pid: number | undefined): boolean {
  if (pid === undefined) {
    return true;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

function pause(): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, PAUSE_MS);
}
