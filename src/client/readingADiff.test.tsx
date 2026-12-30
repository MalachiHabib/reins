import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import type { ReviewContents } from '@/review/model';
import { createDiffSelection } from '@/utils/diffSelection';

import { http } from '@/client/api/api';
import {
  click,
  commit,
  cursorRow,
  fileSection,
  git,
  inFile,
  numbered,
  openReview,
  press,
  rows,
  showPage,
  startRealHubForEachTest,
  write,
} from '@/client/testRepo';

startRealHubForEachTest();

const filesShown = () =>
  [...document.querySelectorAll('main [data-file-path]')].map((file) =>
    file.getAttribute('data-file-path'),
  );
const tree = () => within(document.getElementById('file-tree-panel') ?? document.body);
const treeRows = () =>
  tree()
    .getAllByRole('checkbox')
    .map((box) => {
      const row = box.closest('[data-tree-row]');
      const isViewed = box.getAttribute('aria-checked') === 'true';
      return `${'  '.repeat(Number(row?.getAttribute('data-depth')))}${row?.textContent}${isViewed ? ' ✓' : ''}`;
    });
const expanders = (path: string) =>
  inFile(path)
    .queryAllByRole('button', { name: /^Expand (all|\d+)/ })
    .map((button) => button.getAttribute('aria-label'));
const showsRows = (path: string) => waitFor(() => expect(rows(path).length).toBeGreaterThan(0));
const useSplitView = async () => {
  click('Settings');
  fireEvent.click(await screen.findByRole('button', { name: 'Review' }));
  fireEvent.click(screen.getByRole('button', { name: 'Side by side' }));
  click('Close settings');
};

const threeEdits = numbered(100, { 30: 'LINE 30', 31: 'LINE 31', 60: 'sixty' });

it('shows each kind of change, and the files as a tree', async () => {
  commit({
    'a.txt': numbered(40),
    'gone.txt': 'bye\n',
    'old name.txt': numbered(20),
    'src/app/one.ts': 'const a = 1;\n',
    'src/app/two.ts': 'const b = 1;\n',
  });
  git('mv', 'old name.txt', 'new name.txt');
  git('rm', '-q', 'gone.txt');
  write({
    'a.txt': numbered(40, { 2: 'TWO' }),
    'added.txt': 'new\nfile\n',
    'src/app/one.ts': 'const a = 2;\n',
    'src/app/two.ts': 'const b = 2;\nconst c = 3;\n',
  });
  git('add', '-A');
  await openReview();
  await showPage();
  await showsRows('src/app/two.ts');

  expect(filesShown()).toEqual([
    'a.txt',
    'added.txt',
    'gone.txt',
    'new name.txt',
    'src/app/one.ts',
    'src/app/two.ts',
  ]);
  expect(rows('a.txt')).toEqual([
    '1|1|line 1',
    '2||-line 2',
    '|2|+TWO',
    '3|3|line 3',
    '4|4|line 4',
    '5|5|line 5',
  ]);
  expect(rows('added.txt')).toEqual(['|1|+new', '|2|+file']);
  await waitFor(() => expect(rows('gone.txt')).toEqual([]));
  expect(fileSection('new name.txt')).toHaveTextContent('(renamed from old name.txt)');
  expect(fileSection('src/app/two.ts')).toHaveTextContent('+2-1');
  await waitFor(() =>
    expect(treeRows()).toEqual([
      'a.txt',
      'added.txt',
      'gone.txt ✓',
      'new name.txt',
      'src/app',
      '  one.ts',
      '  two.ts',
    ]),
  );
  expect(tree().getByTitle('Total additions and deletions')).toHaveTextContent('+6-4');
});

it('filters and folds the file tree', async () => {
  commit({ 'a.txt': 'a\n', 'src/one.ts': 'a\n', 'src/two.ts': 'a\n' });
  write({ 'a.txt': 'b\n', 'src/one.ts': 'b\n', 'src/two.ts': 'b\n' });
  await openReview();
  await showPage();

  const filter = tree().getByPlaceholderText('Filter files...');
  fireEvent.change(filter, { target: { value: 'two' } });
  expect(treeRows()).toEqual(['src', '  two.ts']);
  fireEvent.change(filter, { target: { value: '' } });
  expect(treeRows()).toEqual(['a.txt', 'src', '  one.ts', '  two.ts']);

  fireEvent.click(tree().getByTitle('Collapse all'));
  expect(treeRows()).toEqual(['a.txt', 'src']);
  fireEvent.click(tree().getByText('src'));
  expect(treeRows()).toEqual(['a.txt', 'src', '  one.ts', '  two.ts']);
});

it('expands hidden lines above, below and between changes', async () => {
  commit({ 'a.txt': numbered(100) });
  write({ 'a.txt': threeEdits });
  await openReview();
  await showPage();
  await showsRows('a.txt');
  expect(rows('a.txt')).toHaveLength(18);
  await waitFor(() =>
    expect(expanders('a.txt')).toEqual([
      'Expand 20 hidden lines below',
      'Expand 20 hidden lines above',
      'Expand 20 hidden lines below',
      'Expand 20 hidden lines above',
    ]),
  );

  const expand = (index: number) => {
    const button = inFile('a.txt').getAllByRole('button', { name: /^Expand (all|\d+)/ })[index];
    if (button) {
      fireEvent.click(button);
    }
  };
  expand(0);
  await waitFor(() => expect(rows('a.txt')).toHaveLength(38));
  expect(rows('a.txt')[0]).toBe('7|7|line 7');
  expect(expanders('a.txt')[0]).toBe('Expand all 6 hidden lines');

  expand(0);
  await waitFor(() => expect(rows('a.txt')).toHaveLength(44));
  expect(rows('a.txt')[0]).toBe('1|1|line 1');

  expand(0);
  await waitFor(() => expect(rows('a.txt')).toHaveLength(64));
  expect(expanders('a.txt')).toEqual(['Expand all 2 hidden lines', 'Expand 20 hidden lines above']);

  expand(0);
  await waitFor(() => expect(rows('a.txt')).toHaveLength(66));
  expand(0);
  await waitFor(() => expect(rows('a.txt')).toHaveLength(86));
  expect(rows('a.txt').at(-1)).toBe('83|83|line 83');
  expand(0);
  await waitFor(() => expect(rows('a.txt')).toHaveLength(103));
  expect(rows('a.txt').at(-1)).toBe('100|100|line 100');
  expect(expanders('a.txt')).toEqual([]);
});

it('puts old and new side by side in split view, and remembers it', async () => {
  commit({ 'a.txt': numbered(10) });
  write({ 'a.txt': numbered(10, { 3: 'THREE', 4: 'four\nfour and a half' }) });
  await openReview();
  const page = await showPage();
  await showsRows('a.txt');
  await useSplitView();

  const split = [
    '1|line 1|1|line 1',
    '2|line 2|2|line 2',
    '3|line 3|3|THREE',
    '4|line 4|4|four',
    '||5|four and a half',
    '5|line 5|6|line 5',
    '6|line 6|7|line 6',
    '7|line 7|8|line 7',
  ];
  expect(rows('a.txt')).toEqual(split);

  page.unmount();
  await showPage();
  await waitFor(() => expect(rows('a.txt')).toEqual(split));
});

it('shows a whole file, for one file or for all', async () => {
  commit({ 'a.txt': numbered(12), 'b.txt': numbered(9), 'gone.txt': 'bye\n' });
  write({ 'a.txt': numbered(12, { 6: 'SIX' }), 'b.txt': numbered(9, { 1: 'ONE' }) });
  git('rm', '-q', 'gone.txt');
  await openReview();
  await showPage();
  await showsRows('b.txt');

  fireEvent.click(inFile('a.txt').getByTitle('Show this whole file, with comments on any line'));
  await waitFor(() => expect(rows('a.txt')).toHaveLength(12));
  expect(rows('a.txt').slice(4, 7)).toEqual(['5|line 5', '6|SIX', '7|line 7']);
  expect(rows('b.txt')).toHaveLength(5);

  fireEvent.click(screen.getByTitle('Show every file whole, with comments on any line'));
  await waitFor(() => expect(rows('b.txt')).toHaveLength(9));
  fireEvent.click(screen.getByTitle('Show every file as a diff'));
  await waitFor(() => expect(rows('a.txt')).toHaveLength(8));
  expect(rows('b.txt')).toHaveLength(5);
});

it('moves the cursor with the keyboard', async () => {
  commit({ 'a.txt': numbered(100), 'b.txt': 'one\n' });
  write({ 'a.txt': threeEdits, 'b.txt': 'two\n' });
  await openReview();
  await showPage();
  await showsRows('b.txt');

  const steps = (keys: string[]) =>
    keys.map((key) => {
      press(
        key[0] ?? '',
        key.startsWith(']') || key.startsWith('[')
          ? {
              code: key.startsWith(']') ? 'BracketRight' : 'BracketLeft',
              shiftKey: key.endsWith('shift'),
            }
          : {},
      );
      return `${key} ${cursorRow()}`;
    });

  expect(steps(['j', 'j', 'k', 'n', 'n', 'n', 'p'])).toEqual([
    'j 27|27|line 27',
    'j 28|28|line 28',
    'k 27|27|line 27',
    'n 30||-line 30',
    'n 60||-line 60',
    'n 1||-one',
    'p 60||-line 60',
  ]);
  expect(steps([']', ']', '[', '[ shift', '] shift'])).toEqual([
    '] 1||-one',
    '] 27|27|line 27',
    '[ 1||-one',
    '[ shift 27|27|line 27',
    '] shift 1||-one',
  ]);

  fireEvent.click(screen.getByRole('banner', { name: 'Review' }));
  expect(cursorRow()).toBeNull();
});

it('moves between the sides of split view', async () => {
  commit({ 'a.txt': numbered(8) });
  write({ 'a.txt': numbered(8, { 3: 'THREE' }) });
  await openReview();
  await showPage();
  await showsRows('a.txt');
  await useSplitView();

  press('n');
  const side = () =>
    [...document.querySelectorAll('.keyboard-cursor')].map((cell) => cell.textContent?.trim());
  const first = side();
  press('l');
  const right = side();
  press('h');
  expect({ first, right, left: side() }).toEqual({
    first: ['3', 'line 3'],
    right: ['3', 'THREE'],
    left: ['3', 'line 3'],
  });
});

it('marks files viewed, folds them, and forgets that once they change', async () => {
  commit({ 'a.txt': 'a\n', 'src/one.ts': 'a\n', 'src/two.ts': 'a\n' });
  write({ 'a.txt': 'b\n', 'src/one.ts': 'b\n', 'src/two.ts': 'b\n' });
  await openReview();
  const page = await showPage();
  await showsRows('src/two.ts');

  fireEvent.click(inFile('a.txt').getByTitle('Mark as reviewed'));
  await waitFor(() => expect(treeRows()).toEqual(['a.txt ✓', 'src', '  one.ts', '  two.ts']));
  expect(rows('a.txt')).toEqual([]);

  fireEvent.click(tree().getByTitle('Mark all files as reviewed'));
  await waitFor(() => expect(treeRows()).toEqual(['a.txt ✓', 'src ✓', '  one.ts ✓', '  two.ts ✓']));
  fireEvent.click(inFile('src/one.ts').getByTitle('Mark as not reviewed'));
  await waitFor(() => expect(treeRows()).toEqual(['a.txt ✓', 'src', '  one.ts', '  two.ts ✓']));
  expect(rows('src/one.ts')).toEqual(['1||-a', '|1|+b']);

  page.unmount();
  await showPage();
  await waitFor(() => expect(treeRows()).toEqual(['a.txt ✓', 'src', '  one.ts', '  two.ts ✓']));
  cleanup();

  git('commit', '-q', '--allow-empty', '-m', 'moves HEAD');
  write({ 'a.txt': 'c\n' });
  await openReview();
  await showPage();
  await waitFor(() => expect(treeRows()).toEqual(['a.txt', 'src', '  one.ts', '  two.ts ✓']));
  expect(inFile('a.txt').getByText('Updated')).toBeInTheDocument();
});

it('folds one file, or all of them with Alt', async () => {
  commit({ 'a.txt': 'a\n', 'b.txt': 'a\n' });
  write({ 'a.txt': 'b\n', 'b.txt': 'b\n' });
  await openReview();
  await showPage();
  await showsRows('b.txt');
  const fold = (path: string, name: RegExp, altKey = false) =>
    fireEvent.click(inFile(path).getByTitle(name), { altKey });

  fold('a.txt', /^Collapse file/);
  expect([rows('a.txt').length, rows('b.txt').length]).toEqual([0, 2]);
  fold('a.txt', /^Expand file/);
  fold('a.txt', /^Collapse file/, true);
  expect([rows('a.txt').length, rows('b.txt').length]).toEqual([0, 0]);
  fold('b.txt', /^Expand file/, true);
  expect([rows('a.txt').length, rows('b.txt').length]).toEqual([2, 2]);
});

it('hides noise by pattern, by import and by whitespace', async () => {
  commit({ 'a.ts': "import a from 'a';\nconst x = 1;\n", 'b.ts': 'one\n', 'c.ts': 'x\n' });
  write({ 'a.ts': "import b from 'b';\nconst x = 1;\n", 'b.ts': 'two\n', 'c.ts': '  x\n' });
  const review = await openReview();
  await review.call('PUT', 'hidden', { globs: ['nothing.md'] });
  await showPage();
  await showsRows('b.ts');
  expect(filesShown()).toEqual(['a.ts', 'b.ts']);

  click(/^Noise/);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Ignore whitespace changes' }));
  await waitFor(() => expect(filesShown()).toEqual(['a.ts', 'b.ts', 'c.ts']));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Hide import-only changes' }));
  await waitFor(() => expect(filesShown()).toEqual(['b.ts', 'c.ts']));

  const patterns = screen.getByLabelText('Hidden files in this review');
  fireEvent.change(patterns, { target: { value: ' c.ts \n\n' } });
  fireEvent.blur(patterns);
  await waitFor(() => expect(filesShown()).toEqual(['b.ts']));
  expect((await review.call<ReviewContents>('GET', 'review')).hidden).toEqual(['c.ts']);

  const wish = screen.getByLabelText("Describe what you don't want to see");
  fireEvent.change(wish, { target: { value: 'generated code' } });
  fireEvent.keyDown(wish, { key: 'Enter' });
  await waitFor(async () =>
    expect((await review.call<ReviewContents>('GET', 'review')).comments).toMatchObject([
      { on: 'review', messages: [{ body: 'Hide from the diff: generated code' }] },
    ]),
  );
});

it('reads Markdown as source or rendered, with what changed', async () => {
  commit({ 'doc.md': '---\ntitle: One\n---\n# Hi\n\nold words\n\n- a\n- b\n' });
  write({ 'doc.md': '---\ntitle: Two\n---\n# Hi\n\nnew words\n\n- a\n- c\n' });
  await openReview();
  await showPage();
  await showsRows('doc.md');

  fireEvent.click(inFile('doc.md').getByRole('button', { name: 'Preview' }));
  await waitFor(() => expect(rows('doc.md')).toEqual([]));
  const preview = fileSection('doc.md');
  expect(within(preview).getByRole('row', { name: 'title One Two' })).toBeInTheDocument();
  expect(within(preview).getByRole('heading', { name: 'Hi' })).toBeInTheDocument();
  const before = within(preview).getByText('old words').closest('[class*="deletion"]');
  const after = within(preview).getByText('new words').closest('[class*="addition"]');
  expect([before, after]).toEqual([expect.any(Element), expect.any(Element)]);
});

it('shows both versions of an image', async () => {
  commit({ 'pic.png': Buffer.from([137, 80, 0, 1]) });
  write({ 'pic.png': Buffer.from([137, 80, 0, 2]), 'new.png': Buffer.from([137, 80, 0, 3]) });
  git('add', '-A');
  const { id } = await openReview();
  await showPage();
  await waitFor(() => expect(inFile('pic.png').getAllByRole('img')).toHaveLength(2));

  const sources = (path: string) =>
    inFile(path)
      .getAllByRole('img')
      .map((image) => [image.getAttribute('alt'), image.getAttribute('src')]);
  const head = git('rev-parse', '--short=7', 'HEAD').trim();
  expect(sources('pic.png')).toEqual([
    ['Previous version of pic.png', `/r/${id}/api/blob/pic.png?ref=${head}`],
    ['Current version of pic.png', `/r/${id}/api/blob/pic.png?ref=.`],
  ]);
  expect(sources('new.png')).toEqual([['New image new.png', `/r/${id}/api/blob/new.png?ref=.`]]);
});

it('shows an edit made while the page is open', async () => {
  commit({ 'a.txt': 'one\n' });
  write({ 'a.txt': 'two\n' });
  await openReview();
  await showPage();
  await showsRows('a.txt');
  write({ 'a.txt': 'three\n' });
  await waitFor(() => expect(rows('a.txt')).toEqual(['1||-one', '|1|+three']));
}, 20_000);

it('switches between reviews, and says when one is closed', async () => {
  commit({ 'a.txt': 'one\n' });
  commit({ 'z.txt': 'new\n' });
  write({ 'a.txt': 'two\n' });
  const first = await openReview({ title: 'Mine' });
  const second = await openReview({ selection: createDiffSelection('HEAD^', 'HEAD') });
  await showPage();
  const links = () =>
    within(screen.getByRole('complementary', { name: 'Reviews' })).getAllByRole('link');
  expect(links()).toHaveLength(2);
  expect(links().filter((link) => link.getAttribute('aria-current') === 'page')).toHaveLength(1);

  const open = (id: string) => {
    const link = links().find((each) => each.getAttribute('href') === `/r/${id}`);
    if (link) {
      fireEvent.click(link);
    }
  };
  open(second.id);
  await waitFor(() => expect(filesShown()).toEqual(['z.txt']));
  expect(window.location.pathname).toBe(`/r/${second.id}`);
  open(first.id);
  await waitFor(() => expect(filesShown()).toEqual(['a.txt']));

  await http.delete(`/api/reviews/${first.id}`);
  expect(await screen.findByText('This review is closed')).toBeInTheDocument();
}, 20_000);

it('draws long reviews as they are reached, and folds generated files', async () => {
  const names = Array.from({ length: 12 }, (_, i) => `f${String(i + 1).padStart(2, '0')}.txt`);
  const all = (body: string) => Object.fromEntries(names.map((name) => [name, body]));
  commit({ ...all('one\n'), 'a.gen.js': '// @generated\none\n', 'pnpm-lock.yaml': 'a: 1\n' });
  write({ ...all('two\n'), 'a.gen.js': '// @generated\ntwo\n', 'pnpm-lock.yaml': 'a: 2\n' });
  const observed: Element[] = [];
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe(target: Element) {
        observed.push(target);
      }
      unobserve() {}
      disconnect() {}
    },
  );
  await openReview();
  await showPage();
  await showsRows('f05.txt');
  const drawn = () => filesShown().filter((path) => path && rows(path).length > 0);
  await waitFor(() => expect(drawn()).toEqual(names.slice(0, 7)));
  expect(observed).not.toHaveLength(0);
  expect(treeRows()).toContain('pnpm-lock.yaml ✓');
  fireEvent.click(tree().getByText('f11.txt'));
  await waitFor(() => expect(drawn()).toEqual(names.slice(0, 11)));
});

it('jumps to the first and last file, and marks files viewed one after the other', async () => {
  commit({ 'a.txt': 'one\n', 'b.txt': 'one\n', 'c.txt': 'one\n' });
  write({ 'a.txt': 'aa\n', 'b.txt': 'bb\n', 'c.txt': 'cc\n' });
  await openReview();
  await showPage();
  await showsRows('c.txt');
  const seen: unknown[] = [];
  press('}', { shiftKey: true, code: 'BracketRight' });
  press('j');
  seen.push(cursorRow());
  press('{', { shiftKey: true, code: 'BracketLeft' });
  press('j');
  seen.push(cursorRow());
  press('V');
  await waitFor(() => expect(treeRows()).toEqual(['a.txt ✓', 'b.txt', 'c.txt']));
  press('j');
  seen.push(cursorRow());
  expect(seen).toEqual(['|1|+cc', '|1|+aa', '|1|+bb']);
});
