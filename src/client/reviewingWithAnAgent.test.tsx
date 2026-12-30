import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, it } from 'vitest';

import { http } from '@/client/api/api';
import type { ReviewContents } from '@/review/model';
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

const openReviewOf = async (before: string, after: string) => {
  commit({ 'a.txt': before });
  write({ 'a.txt': after });
  const review = await openReview();
  await showPage();
  await waitFor(() => expect(rows('a.txt').length).toBeGreaterThan(0));
  return review;
};
const nextRound = () => within(screen.getByRole('region', { name: 'Next round' }));
const typeInto = (placeholder: string | RegExp, value: string) =>
  fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });
const comment = async (body: string) => {
  press('c');
  await screen.findByPlaceholderText('Leave a comment...');
  typeInto('Leave a comment...', body);
  click('Add comment');
  await screen.findByText(body);
  await waitFor(() => expect(screen.queryByPlaceholderText('Leave a comment...')).toBeNull());
};
const steps = () =>
  within(screen.getByRole('navigation', { name: 'Rounds' }))
    .getAllByRole('button', { name: /Whole change|Round/ })
    .map((step) => step.textContent);

it('writes, edits and deletes a comment on a line', async () => {
  const review = await openReviewOf(numbered(5), numbered(5, { 3: 'THREE' }));
  const messages = async () =>
    (await review.call<ReviewContents>('GET', 'review')).comments.map(
      ({ on, code, messages: all }) => ({
        on,
        code,
        said: all.map(({ body }) => body),
      }),
    );

  press('n');
  press('j');
  await comment('Why THREE?');
  const place = { file: 'a.txt', side: 'new', start: 3, end: 3 };
  expect(await messages()).toEqual([{ on: place, code: 'THREE', said: ['Why THREE?'] }]);
  expect(nextRound().getByText('· 1 line comment')).toBeInTheDocument();

  fireEvent.click(screen.getByTitle('Edit message'));
  typeInto('Edit your message...', 'Why not 3?');
  click('Save');
  await screen.findByText('Why not 3?');
  expect(await messages()).toMatchObject([{ said: ['Why not 3?'] }]);

  click('Write a reply...');
  typeInto('Write a reply...', 'Or three?');
  fireEvent.click(screen.getAllByRole('button', { name: 'Reply' }).at(-1) ?? document.body);
  await screen.findByText('Or three?');
  expect(await messages()).toMatchObject([{ said: ['Why not 3?', 'Or three?'] }]);

  click('Delete reply');
  fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(screen.queryByText('Or three?')).toBeNull());
  click('Remove thread');
  await waitFor(() => expect(screen.queryByText('Why not 3?')).toBeNull());
  expect(await messages()).toEqual([]);
});

it('comments on a range of lines picked with the mouse', async () => {
  const review = await openReviewOf(numbered(8), numbered(8, { 3: 'THREE', 4: 'FOUR' }));
  const row = (text: string) =>
    within(fileSection('a.txt'))
      .getAllByRole('row')
      .find((each) => each.textContent?.includes(text)) ?? document.body;

  fireEvent.mouseEnter(row('THREE'));
  fireEvent.mouseDown(await within(row('THREE')).findByRole('button'));
  fireEvent.mouseEnter(row('line 5'));
  fireEvent.mouseMove(row('line 5'));
  fireEvent.mouseUp(row('line 5'));
  await screen.findByPlaceholderText('Leave a comment...');
  typeInto('Leave a comment...', 'These three');
  click('Add comment');
  await screen.findByText('These three');
  expect((await review.call<ReviewContents>('GET', 'review')).comments).toMatchObject([
    { on: { side: 'new', start: 3, end: 5 }, code: 'THREE\nFOUR\nline 5' },
  ]);
});

it('goes through a round: ask, send, look at each answer, follow up', async () => {
  const review = await openReviewOf(numbered(30), numbered(30, { 3: 'THREE', 20: 'TWENTY' }));
  expect(steps()).toEqual(['Whole change']);
  press('n');
  press('j');
  await comment('Spell it out');
  press('n');
  press('j');
  await comment('Not in capitals');
  click('Comment on the whole change');
  typeInto(/^Anything that isn't/, 'Looks good');
  click('Add comment');
  await waitFor(() =>
    expect(nextRound().getByText('· 2 line comments, 1 on the whole change')).toBeInTheDocument(),
  );

  fireEvent.click(nextRound().getByRole('button', { name: /^Next round/ }));
  expect(
    nextRound()
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual(['a.txt:3Spell it out', 'a.txt:20Not in capitals', 'whole changeLooks good']);
  fireEvent.click(nextRound().getByRole('button', { name: /^Send/ }));
  await waitFor(() =>
    expect(steps()).toEqual(['Whole change', expect.stringMatching(/^Round 1· sent/)]),
  );

  await review.call('POST', 'comments', [
    {
      type: 'reply',
      filePath: 'a.txt',
      position: { side: 'new', line: 3 },
      body: 'Done, spelled out',
      author: 'agent',
    },
  ]);
  write({ 'a.txt': numbered(30, { 3: 'the third', 20: 'TWENTY', 28: 'extra' }) });
  await review.call('POST', 'sends/done', { after: 1 });

  const round = screen.getByRole('button', { name: /^Round 1/ });
  await waitFor(() => expect(round.textContent).toBe('Round 1'));
  fireEvent.click(round);
  const rail = within(await screen.findByRole('complementary', { name: 'Round 1 asks' }));
  const asks = () => rail.getAllByRole('button').map((item) => item.textContent);
  const settled = () => rail.getByRole('img').getAttribute('aria-label');
  const shows = async (...parts: string[]) => {
    for (const part of parts) {
      await waitFor(() =>
        expect(document.querySelector('[data-scroll-pane]')).toHaveTextContent(part),
      );
    }
  };
  await waitFor(() => expect(asks()).toContain('Also changed'));
  const seen: unknown[] = [asks(), settled()];
  await shows('Whole change', 'You', 'Looks good');

  press('y');
  await shows('a.txt:3', 'Spell it out', 'Done, spelled out', 'the third');
  seen.push(settled());

  press(' ');
  const file = within(await screen.findByRole('dialog', { name: 'a.txt' }));
  await file.findByText(/extra/);
  press('Escape');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  press('f');
  typeInto('What should change?', 'Use words');
  click('Add follow-up');
  await waitFor(() => expect(nextRound().getByText('· 1 line comment')).toBeInTheDocument());
  await shows('a.txt:20', 'Not in capitals');
  seen.push(settled());
  press('k');
  await shows('Your follow-up', 'Use words');

  fireEvent.click(rail.getByRole('button', { name: 'Also changed' }));
  await shows('Also changed in Round 1', 'a.txt', 'extra');
  fireEvent.click(rail.getByRole('button', { name: 'Wrap up' }));
  await shows('1 ask still open', 'Not in capitals');
  press('[', { code: 'BracketLeft' });
  await waitFor(() => expect(rows('a.txt').length).toBeGreaterThan(0));
  expect(seen).toEqual([
    [
      '1.Looks goodWhole change',
      '2.Spell it outa.txt:3',
      '3.Not in capitalsa.txt:20',
      'Also changed',
      'Wrap up',
    ],
    '0 of 3 settled',
    '1 of 3 settled',
    '2 of 3 settled',
  ]);
}, 20_000);

it('looks closer at a line and asks about it', async () => {
  const review = await openReviewOf(
    'function add(a, b) {\n  return a + b;\n}\n',
    'function add(a, b) {\n  return b + a;\n}\n',
  );
  press('n');
  press('j');
  press('d');
  const look = within(await screen.findByRole('dialog', { name: 'Look closer' }));
  fireEvent.change(look.getByLabelText('Ask about this code'), { target: { value: 'Why?' } });
  fireEvent.click(look.getByRole('button', { name: 'Ask' }));
  await look.findByText('Why?');

  const { questions } = await review.call<ReviewContents>('GET', 'review');
  expect(questions).toMatchObject([
    { file: 'a.txt', start: 2, end: 2, messages: [{ body: 'Why?' }] },
  ]);
  await review.call('POST', 'questions/take');
  await review.call('POST', `questions/${questions[0]?.id}/answer`, {
    body: 'Order does not matter',
  });
  await look.findByText('Order does not matter');
  fireEvent.click(look.getByRole('button', { name: 'Build this' }));
  await waitFor(() => expect(nextRound().getByText('· 1 line comment')).toBeInTheDocument());
}, 20_000);

it('commits and pushes through the agent', async () => {
  git('init', '-q', '--bare', '../remote.git');
  git('remote', 'add', 'origin', '../remote.git');
  const review = await openReviewOf('one\n', 'two\n');
  fireEvent.click(nextRound().getByRole('button', { name: 'Commit' }));
  fireEvent.click(nextRound().getAllByRole('button', { name: 'Commit' })[0] ?? document.body);
  await screen.findByText('Writing the commit message…');
  await review.call('POST', 'commit/proposal', { message: 'feat: two' });
  const message = await screen.findByLabelText('Commit message');
  expect(message).toHaveValue('feat: two');
  fireEvent.change(message, { target: { value: 'feat: two, not one' } });
  click('Approve');
  await screen.findByText('Committing…');
  expect(await review.call('GET', 'commit')).toMatchObject({
    request: { status: 'approved', message: 'feat: two, not one' },
  });
  git('add', '-A');
  git('commit', '-qm', 'feat: two, not one');
  await review.call('POST', 'sends/done', { after: 2 });
  await screen.findByRole('button', { name: 'Push' });
  expect(screen.getByText('Committed')).toBeInTheDocument();
  click('Push');
  await screen.findByText('Pushing…');
  git('push', '-q', '-u', 'origin', 'main');
  await review.call('POST', 'sends/done', { after: 3 });
  await screen.findByText('Pushed');
}, 20_000);

it('shows help, and stops the other keys while it is open', async () => {
  await openReviewOf('one\n', 'two\n');
  press('?');
  const help = await screen.findByRole('dialog', { name: 'Keyboard Shortcuts' });
  expect(
    within(help)
      .getAllByRole('heading')
      .map((heading) => heading.textContent),
  ).toEqual([
    'Keyboard Shortcuts',
    'Tabs (Files changed, Diagrams)',
    'Scrolling (every tab, and in a round)',
    'Line Navigation',
    'File Navigation',
    'Chunk Navigation',
    'Comment Navigation',
    'Side Navigation (Side-by-side mode)',
    'In a round',
    'Actions',
  ]);
  press('n');
  expect(cursorRow()).toBeNull();
  press('?');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  press('n');
  expect(cursorRow()).toBe('1||-one');
  press('v');
  await waitFor(() => expect(rows('a.txt')).toEqual([]));
  press('v');
  await waitFor(() => expect(rows('a.txt')).toHaveLength(2));
  press(' ');
  await waitFor(() => expect(rows('a.txt')).toEqual(['1|two']));
  expect(inFile('a.txt').getByTitle('Show this file as a diff')).toBeInTheDocument();
});

it('changes how the page looks, and keeps it for the next visit', async () => {
  commit({ 'a.txt': 'one\n' });
  write({ 'a.txt': 'two\n' });
  await openReview();
  const page = await showPage();
  click('Settings');
  const look = () => {
    const { dataset, style } = document.documentElement;
    const { theme, palette, colorVision } = dataset;
    return { theme, palette, colorVision, size: style.getPropertyValue('--app-font-size') };
  };
  fireEvent.change(await screen.findByRole('slider'), { target: { value: '18' } });
  click('Dark');
  click('Deuteranopia');
  const changed = { theme: 'dark', palette: 'github', colorVision: 'deuteranopia', size: '18px' };
  expect(look()).toEqual(changed);

  await waitFor(async () => {
    const { data } = await http.get<{ client: unknown }>('/api/user-settings');
    expect(data.client).toMatchObject({ appearance: { fontSize: 18 } });
  });
  page.unmount();
  window.localStorage.clear();
  await showPage();
  await waitFor(() => expect(look()).toEqual(changed));

  click('Settings');
  click('Reset Appearance Defaults');
  expect(look()).toMatchObject({ theme: 'light', colorVision: 'normal', size: '14px' });
});

const says = (line: number, body: string, side = 'new') => ({
  type: 'thread',
  filePath: 'a.txt',
  position: { side, line },
  body,
  author: 'agent',
});

it("answers the agent's question with one of its options, or in words", async () => {
  const review = await openReviewOf(numbered(5), numbered(5, { 3: 'THREE' }));
  await review.call('POST', 'comments', [
    says(3, 'Which one?\n\n- (a) Capitals\n- (b) Lower case'),
  ]);
  const answer = within(await screen.findByRole('group', { name: 'Answer' }));
  const picked = () =>
    answer
      .getAllByRole('button')
      .filter((each) => each.getAttribute('aria-pressed') === 'true')
      .map((each) => each.textContent);
  const answers = async () =>
    (await review.call<ReviewContents>('GET', 'review')).comments[0]?.messages
      .slice(1)
      .map(({ body }) => body);

  fireEvent.click(answer.getByRole('button', { name: '(b) Lower case' }));
  await waitFor(() => expect(picked()).toEqual(['(b) Lower case']));
  expect(await answers()).toEqual(['b']);

  fireEvent.click(answer.getByRole('button', { name: '(a) Capitals' }));
  await waitFor(() => expect(picked()).toEqual(['(a) Capitals']));
  expect(await answers()).toEqual(['a']);

  fireEvent.click(answer.getByRole('button', { name: 'Something else...' }));
  typeInto('Write your own answer...', 'Small caps');
  click('Reply');
  await waitFor(() => expect(picked()).toEqual(['Something else...']));
  expect(await answers()).toEqual(['Small caps']);
}, 20_000);

it('steps through comments, and folds them', async () => {
  const review = await openReviewOf(numbered(60), numbered(60, { 3: 'THREE', 40: 'FORTY' }));
  await review.call('POST', 'comments', [says(3, 'First note'), says(40, 'Second note')]);
  await screen.findByText('Second note');

  const visited = ['N', 'N', 'P'].map((key) => {
    press(key);
    return cursorRow();
  });
  expect(visited).toEqual(['|3|+THREE', '|40|+FORTY', '|3|+THREE']);

  fireEvent.click(screen.getAllByRole('button', { name: 'Collapse thread' })[0] ?? document.body);
  expect(screen.getByRole('button', { name: 'Expand thread' })).toBeInTheDocument();
}, 20_000);

it('comments on either side in split view', async () => {
  const review = await openReviewOf(numbered(5), numbered(5, { 3: 'THREE' }));
  click('Settings');
  fireEvent.click(await screen.findByRole('button', { name: 'Review' }));
  click('Side by side');
  click('Close settings');
  press('n');
  press('c');
  expect(screen.queryByPlaceholderText('Leave a comment...')).toBeNull();
  press('l');
  await comment('About the new line');

  const old = within(fileSection('a.txt'))
    .getAllByRole('cell')
    .find((cell) => cell.textContent === '3');
  if (!old) {
    throw new Error('There is no old line 3');
  }
  fireEvent.mouseEnter(old);
  fireEvent.mouseMove(old);
  fireEvent.mouseOver(old);
  fireEvent.mouseDown(within(old.closest('tr') ?? old).getByRole('button'));
  fireEvent.mouseUp(old);
  await screen.findByPlaceholderText('Leave a comment...');
  typeInto('Leave a comment...', 'About the old line');
  click('Add comment');
  await screen.findByText('About the old line');

  const { comments } = await review.call<ReviewContents>('GET', 'review');
  expect(comments.map(({ on, code }) => ({ on, code }))).toEqual([
    { on: { file: 'a.txt', side: 'new', start: 3, end: 3 }, code: 'THREE' },
    { on: { file: 'a.txt', side: 'old', start: 3, end: 3 }, code: 'line 3' },
  ]);
});
