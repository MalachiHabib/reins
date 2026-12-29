import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ALLOWED = [
  "import('@/utils/a');",
  "import('mermaid');",
  "type A = typeof import('@/utils/a');",
  "vi.mock('@/utils/a');",
  "vi.stubEnv('./a', 'b');",
  "read('./a');",
  "import('.hidden');",
];

const REFUSED = [
  "import('./a');",
  "import('..');",
  'import(`./${name}`);',
  "type B = typeof import('./a');",
  "type C = import('../a').C;",
  "vi.mock('./a');",
  "vi.doMock('../a', () => ({}));",
  "vi.importActual('./a');",
  "vi.mock(import('./a'));",
];

type Report = { diagnostics: { labels: { span: { line: number } }[] }[] };

describe('no-relative-paths', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'reins-lint-'));
  });
  afterAll(() => rmSync(dir, { recursive: true }));

  it('refuses relative paths that no-restricted-imports misses, and nothing else', () => {
    const lines = [...ALLOWED, ...REFUSED];
    writeFileSync(join(dir, 'code.ts'), lines.join('\n'));
    writeFileSync(
      join(dir, 'config.json'),
      JSON.stringify({
        jsPlugins: [resolve('dev/lint/noRelativePaths.ts')],
        categories: { correctness: 'off' },
        rules: { 'reins/no-relative-paths': 'warn' },
      }),
    );

    const args = ['-c', join(dir, 'config.json'), '--format', 'json', join(dir, 'code.ts')];
    const report = JSON.parse(
      execFileSync(resolve('node_modules/.bin/oxlint'), args, { encoding: 'utf8' }),
    ) as Report;

    const refused = report.diagnostics.map(({ labels }) => lines[(labels[0]?.span.line ?? 0) - 1]);
    expect(new Set(refused)).toEqual(new Set(REFUSED));
  });
});
