import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

import { expect, it } from 'vitest';

const reins = (args: string[], input = '') => {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [resolve('src/cli/index.ts'), ...args],
    { input, encoding: 'utf8' },
  );
  return { status, stdout, stderr };
};

it.for([
  [['--context', '-1'], '--context must be a non-negative integer'],
  [['--context', 'x'], '--context must be a non-negative integer'],
  [['--view', 'sideways'], '--view must be one of diff, file, got "sideways"'],
  [['--comment', 'nope'], 'Invalid comment JSON'],
  [['--widget', 'nope'], 'Invalid --widget JSON'],
  [['--widget-file', 'missing.mmd'], 'missing.mmd: file not found'],
  [['-', '--context', '1'], '--context option cannot be used with stdin diff'],
  [['-', '--merge-base'], '--merge-base option cannot be used with stdin diff'],
  [['-', '--view', 'file'], '--view file cannot be used with stdin diff (there are no files)'],
  [['-'], 'No diff content received from stdin'],
] as const)('%j is refused with its reason', ([args, reason]) => {
  expect(reins([...args])).toEqual({ status: 1, stdout: '', stderr: `Error: ${reason}\n` });
});
