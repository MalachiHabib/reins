import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const known = new Map<string, { stamp: string; value: unknown }>();

function stampOf(file: string): string | undefined {
  const stats = statSync(file, { throwIfNoEntry: false });
  return stats && `${stats.ino}:${stats.mtimeMs}:${stats.size}`;
}

export function readJson(file: string): unknown {
  const stamp = stampOf(file);
  if (!stamp) {
    known.delete(file);
    return undefined;
  }
  const last = known.get(file);
  if (last?.stamp === stamp) {
    return last.value;
  }
  try {
    const value: unknown = JSON.parse(readFileSync(file, 'utf8'));
    known.set(file, { stamp, value });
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
