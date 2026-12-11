import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

test('offline navigation serves only the app’s precached static fallback', async () => {
  const worker = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
  const handlers = new Map();
  let cachedPaths;
  let cacheUsed;
  const offline = new Response('RevletMail offline');
  runInNewContext(worker, {
    URL, Response, fetch: async () => { throw new Error('network unavailable'); },
    self: {
      location: { origin: 'https://mail.example.test' },
      addEventListener: (name, listener) => handlers.set(name, listener),
      skipWaiting() {},
    },
    caches: {
      open: async name => ({
        addAll: async paths => { cacheUsed = name; cachedPaths = Array.from(paths); },
      }),
      match: async (path, options) => path === '/offline.html' && options?.cacheName === cacheUsed ? offline : undefined,
    },
  });
  let task;
  handlers.get('install')({ waitUntil: promise => { task = promise; } });
  await task;
  assert.ok(cachedPaths.includes('/offline-reconnect.js'));
  for (const path of cachedPaths) await readFile(new URL(`../public${path}`, import.meta.url));

  const request = path => ({
    method: 'GET', url: new URL(path, 'https://mail.example.test').href, mode: 'navigate',
  });
  const fetchHandler = handlers.get('fetch');
  let response;
  fetchHandler({ request: request('/mail/inbox'), respondWith: value => { response = value; } });
  assert.equal(await response, offline);
  for (const path of ['/api/mail/emails', '/_next/data/build/mail/inbox.json']) {
    fetchHandler({ request: request(path), respondWith: () => assert.fail('Data requests must bypass the shell cache') });
  }
});
