import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import express from 'express';
import { afterEach, expect, it } from 'vitest';

import { ownRequestsOnly } from '@/server/ownRequestsOnly';

let server: Server;

async function ask(method: string, headers: Record<string, string>, boundHost = '127.0.0.1') {
  const app = express();
  app.use(ownRequestsOnly(boundHost));
  app.use((_req, res) => res.json({}));
  server = await new Promise<Server>((resolve) => {
    const started = app.listen(0, '127.0.0.1', () => resolve(started));
  });
  const { port } = server.address() as AddressInfo;
  return new Promise<number | undefined>((resolve, reject) => {
    request({ host: '127.0.0.1', port, method, headers }, (res) => {
      res.resume();
      resolve(res.statusCode);
    })
      .on('error', reject)
      .end();
  });
}

afterEach(() => {
  server.closeAllConnections();
  server.close();
});

it.each(['localhost:4960', '127.0.0.1:4960', '[::1]:4960', '192.168.1.20:4960'])(
  'answers a request addressed to %s',
  async (host) => {
    expect(await ask('GET', { host })).toBe(200);
  },
);

it.each(['evil.example', 'evil.example:4960', 'localhost.evil.example', '127.0.0.1.evil.example'])(
  'refuses a request addressed to %s',
  async (host) => {
    expect(await ask('GET', { host })).toBe(403);
  },
);

it('answers to the name it was started on', async () => {
  expect(await ask('GET', { host: 'my-mac.local:4960' }, 'my-mac.local')).toBe(200);
});

it('takes changes from its own page and from the CLI, which sends no origin', async () => {
  const host = '127.0.0.1:4960';
  expect(await ask('POST', { host, origin: 'http://127.0.0.1:4960' })).toBe(200);
  server.close();
  expect(await ask('POST', { host })).toBe(200);
});

it.each(['https://evil.example', 'http://127.0.0.1:3000', 'null'])(
  'refuses changes from a page on %s',
  async (origin) => {
    expect(await ask('POST', { host: '127.0.0.1:4960', origin })).toBe(403);
  },
);
