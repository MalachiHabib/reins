import type { RuleTester } from 'oxlint/plugins-dev';

type Rule = Parameters<RuleTester['run']>[1];

const RELATIVE_PATH = /^['"`]\.\.?(\/|['"`])/;
const VITEST_MODULE_CALLS = new Set([
  'mock',
  'doMock',
  'unmock',
  'doUnmock',
  'importActual',
  'importMock',
]);

export const noRelativePaths: Rule = {
  create({ report, sourceCode }) {
    const check = (path: Parameters<typeof sourceCode.getText>[0]) => {
      if (path && RELATIVE_PATH.test(sourceCode.getText(path))) {
        report({ node: path, message: 'Import through an alias: @/ for src, @dev/ for dev.' });
      }
    };
    return {
      ImportExpression: ({ source }) => check(source),
      TSImportType: ({ source }) => check(source),
      CallExpression({ callee, arguments: [path] }) {
        if (callee.type !== 'MemberExpression' || callee.property.type !== 'Identifier') {
          return;
        }
        const isVitest = callee.object.type === 'Identifier' && callee.object.name === 'vi';
        if (isVitest && VITEST_MODULE_CALLS.has(callee.property.name)) {
          check(path);
        }
      },
    };
  },
};

export default { meta: { name: 'reins' }, rules: { 'no-relative-paths': noRelativePaths } };
