import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterEach, beforeEach, expect, it } from 'vitest';

import { withLock } from '@/review/lock';

let dir: string;
let lock: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'reins-lock-'));
  lock = join(dir, 'lock');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it('lets go when the work fails', () => {
  expect(() =>
    withLock(lock, () => {
      throw new Error('no');
    }),
  ).toThrow('no');
  expect(existsSync(lock)).toBe(false);
});

it('takes over a lock whose command died', () => {
  writeFileSync(lock, '999999999');
  expect(withLock(lock, () => 'done')).toBe('done');
});

it('lets one process change a file at a time', async () => {
  const count = join(dir, 'count');
  writeFileSync(count, '0');
  writeFileSync(lock, '999999999');
  const script = `
    import { readFileSync, writeFileSync } from 'node:fs';
    import { withLock } from ${JSON.stringify(resolve('src/review/lock.ts'))};
    for (let i = 0; i < 50; i++) {
      withLock(${JSON.stringify(lock)}, () => {
        const count = Number(readFileSync(${JSON.stringify(count)}, 'utf8'));
        writeFileSync(${JSON.stringify(count)}, String(count + 1));
      });
    }`;
  const run = () =>
    new Promise((done) =>
      spawn(process.execPath, ['-e', script], { stdio: 'inherit' }).on('close', done),
    );
  expect(await Promise.all([run(), run(), run(), run()])).toEqual([0, 0, 0, 0]);
  expect(readFileSync(count, 'utf8')).toBe('200');
}, 30_000);
