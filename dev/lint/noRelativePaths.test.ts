import { RuleTester } from 'oxlint/plugins-dev';
import { describe, it } from 'vitest';

import { noRelativePaths } from '@dev/lint/noRelativePaths';

RuleTester.describe = describe;
RuleTester.it = it;

const flagged = (code: string) => ({ code, errors: 1 });

new RuleTester({ languageOptions: { parserOptions: { lang: 'ts' } } }).run(
  'no-relative-paths',
  noRelativePaths,
  {
    valid: [
      "import('@/utils/a')",
      "import('mermaid')",
      "type A = typeof import('@/utils/a')",
      "vi.mock('@/utils/a')",
      "vi.stubEnv('./a', 'b')",
      "read('./a')",
      "import('.hidden')",
    ],
    invalid: [
      flagged("import('./a')"),
      flagged("import('../a')"),
      flagged("import('..')"),
      flagged('import(`./${name}`)'),
      flagged("type A = typeof import('./a')"),
      flagged("type A = import('../a').A"),
      flagged("vi.mock('./a')"),
      flagged("vi.doMock('../a', () => ({}))"),
      flagged("vi.importActual('./a')"),
      flagged("vi.mock(import('./a'))"),
    ],
  },
);
