import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const cachedFiles = new Map<string, { stamp: string; value: unknown }>();

function stampOf(file: string): string | undefined {
  const stats = statSync(file, { throwIfNoEntry: false });
  return stats && `${stats.ino}:${stats.mtimeMs}:${stats.size}`;
}

export function readJson(file: string): unknown {
  const stamp = stampOf(file);
  if (!stamp) {
    cachedFiles.delete(file);
    return undefined;
  }
  const cached = cachedFiles.get(file);
  if (cached?.stamp === stamp) {
    return cached.value;
  }
  try {
    const value: unknown = JSON.parse(readFileSync(file, 'utf8'));
    cachedFiles.set(file, { stamp, value });
    return value;
  } catch (error) {
    console.error(`Failed to read ${file}:`, error);
    return undefined;
  }
}

export function writeJson(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(temp, file);
}
