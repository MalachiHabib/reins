import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { configure, fireEvent, getConfig, screen, waitFor, within } from '@testing-library/react';
import axios, { type AxiosAdapter } from 'axios';
import { afterEach, beforeEach, expect, vi } from 'vitest';

import { http } from '@/client/api/api';
import { render } from '@/client/api/testing';
import { Page } from '@/client/page/Page';
import { resetClientSettingsForTests } from '@/client/settings/userSettings';
import { startHub } from '@/server/hub';
import type { OpenedReview, ReviewOptions } from '@/types/reviews';
import { DiffMode } from '@/types/watch';
import { createDiffSelection } from '@/utils/diffSelection';

const gitEnv = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
);

let dir: string;
let server: Server;
const mockedAdapter = http.defaults.adapter;

let requestsOnTheirWay = 0;
const countingRequests =
  (send: AxiosAdapter): AxiosAdapter =>
  async (config) => {
    requestsOnTheirWay += 1;
    try {
      return await send(config);
    } finally {
      requestsOnTheirWay -= 1;
    }
  };

export const git = (...args: string[]) =>
  execFileSync('git', args, {
    cwd: join(dir, 'repo'),
    env: gitEnv,
    encoding: 'utf8',
    stdio: 'pipe',
  });

export const write = (files: Record<string, string | Buffer>) => {
  for (const [path, content] of Object.entries(files)) {
    const file = join(dir, 'repo', path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
};
export const commit = (files: Record<string, string | Buffer>) => {
  write(files);
  git('add', '-A');
  git('commit', '-qm', 'change');
};
export const numbered = (count: number, changes: Record<number, string> = {}) =>
  Array.from({ length: count }, (_, i) => `${changes[i + 1] ?? `line ${i + 1}`}\n`).join('');

class EverythingIsInView implements Pick<
  IntersectionObserver,
  'observe' | 'unobserve' | 'disconnect'
> {
  constructor(private readonly onChange: IntersectionObserverCallback) {}
  observe(target: Element) {
    const entry = { isIntersecting: true, target } as IntersectionObserverEntry;
    queueMicrotask(() => this.onChange([entry], this as unknown as IntersectionObserver));
  }
  unobserve() {}
  disconnect() {}
}

export function startRealHubForEachTest() {
  const { asyncUtilTimeout } = getConfig();
  beforeEach(async () => {
    configure({ asyncUtilTimeout: 5000 });
    vi.stubGlobal('IntersectionObserver', EverythingIsInView);
    dir = mkdtempSync(join(tmpdir(), 'reins-page-'));
    mkdirSync(join(dir, 'repo'));
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'Test');
    git('config', 'commit.gpgsign', 'false');
    vi.stubEnv('REINS_CONFIG_DIR', join(dir, 'config'));
    server = await startHub(0, '127.0.0.1');
    const { port } = server.address() as AddressInfo;
    http.defaults.baseURL = `http://127.0.0.1:${port}`;
    http.defaults.adapter = countingRequests(axios.getAdapter('http'));
    window.localStorage.clear();
    resetClientSettingsForTests();
    window.history.replaceState(null, '', '/');
  });
  afterEach(async () => {
    configure({ asyncUtilTimeout });
    server.closeAllConnections();
    await new Promise((closed) => server.close(closed));
    http.defaults.baseURL = undefined;
    http.defaults.adapter = mockedAdapter;
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    rmSync(dir, { recursive: true, force: true });
  });
}

export async function openReview(options: Partial<ReviewOptions> = {}) {
  const { data } = await http.post<OpenedReview>('/api/reviews', {
    repoPath: join(dir, 'repo'),
    selection: createDiffSelection('HEAD', '.'),
    diffMode: DiffMode.DOT,
    ...options,
  });
  return {
    id: data.id,
    call: async <T,>(method: string, path: string, body?: unknown) =>
      (await http.request<T>({ method, url: `/r/${data.id}/api/${path}`, data: body })).data,
    text: async () =>
      (await http.get<string>(`/r/${data.id}/api/comments/text`, { responseType: 'text' })).data,
  };
}

export async function showPage() {
  const page = render(<Page />);
  await screen.findByPlaceholderText('Filter files...');
  await waitFor(() => expect(requestsOnTheirWay).toBe(0));
  return page;
}

export const fileSection = (path: string) => {
  const section = document.querySelector<HTMLElement>(`main [data-file-path="${path}"]`);
  if (!section) {
    throw new Error(`${path} is not on the page`);
  }
  return section;
};
export const inFile = (path: string) => within(fileSection(path));

const textOf = (cell: Element) => cell.textContent?.trim() ?? '';
export const rows = (path: string) =>
  [...fileSection(path).querySelectorAll('[data-diff-line-row="true"]')].map((row) =>
    [...row.children].map(textOf).join('|'),
  );
export const cursorRow = () => {
  const row = document.querySelector('.keyboard-cursor')?.closest('tr');
  return row ? [...row.children].map(textOf).join('|') : null;
};
export const press = (key: string, init: KeyboardEventInit = {}) => {
  const code = /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : { ' ': 'Space' }[key];
  const shiftKey = /^[A-Z?]$/.test(key);
  const event = { key, code, shiftKey, ...init };
  fireEvent.keyDown(document.body, event);
  fireEvent.keyUp(document.body, event);
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });
export const click = (name: string | RegExp) => fireEvent.click(button(name));
