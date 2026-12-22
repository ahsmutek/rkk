import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import { FakeCacheStorage } from 'offline/fakeCaches';

const ORIGIN = 'https://rkk.test';
const CHUNK = '/_next/static/chunks/pages/%5Bslug%5D-abc.js';
const BUNDLE = '{"schema":1}';
const source = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');

const bundle = (kind, name, slugs) => ({
  kind,
  url: `/content/${name}.1.json`,
  sha256: createHash('sha256').update(BUNDLE).digest('hex'),
  slugs,
});
const BUILD = {
  version: 'v1',
  buildId: 'b1',
  assets: [
    ['/', 'r1'],
    ['/[slug]', 'r1', '/aniol'],
    ['/czytania/[slug]', 'r1', '/czytania/czytanie'],
    ['/_offline', 'r1'],
    [decodeURI(CHUNK), null],
    ['/logo.svg', 'l1'],
  ],
  shells: {
    '/': '/',
    '/[slug]': '/[slug]',
    '/czytania/[slug]': '/czytania/[slug]',
    '/_offline': '/_offline',
  },
  content: {
    schema: 1,
    version: 'c1',
    bundles: {
      custom: bundle('custom', 'custom', ['aniol', 'święty']),
      'vol-1': bundle('reading', 'vol-1', ['czytanie']),
    },
  },
};

const respond = (body, type) =>
  new Response(body, { headers: { 'content-type': type } });

describe('service worker', () => {
  let caches;
  let online;
  let responses;
  let fetched;

  const fakeFetch = async input => {
    const { pathname } = new URL(input.url ?? input, ORIGIN);
    fetched.push(pathname);
    if (!online) throw new TypeError('Failed to fetch');
    if (responses[pathname]) return responses[pathname]();
    if (pathname.endsWith('.js')) return respond('js', 'text/javascript');
    if (pathname.endsWith('.svg')) return respond('svg', 'image/svg+xml');
    if (pathname.startsWith('/content/')) {
      return respond(BUNDLE, 'application/json');
    }
    return respond(`page ${pathname} "buildId":"b1"`, 'text/html');
  };

  function startWorker(build = BUILD) {
    const listeners = {};
    const self = {
      location: new URL(`${ORIGIN}/sw.js`),
      registration: {},
      clients: { claim: jest.fn() },
      skipWaiting: jest.fn(),
      addEventListener: (type, listener) => {
        listeners[type] = listener;
      },
    };
    const script = source.replace('__BUILD__', () => JSON.stringify(build));
    new Function('self', 'caches', 'fetch', script)(self, caches, fakeFetch);

    const dispatch = async (type, event = {}) => {
      const work = [];
      listeners[type]({ ...event, waitUntil: promise => work.push(promise) });
      await Promise.all(work);
    };
    const request = async (url, options = {}) => {
      let response;
      listeners.fetch({
        request: { url: new URL(url, ORIGIN).href, method: 'GET', ...options },
        respondWith: promise => {
          response = promise;
        },
      });
      return response;
    };
    const open = url => request(url, { mode: 'navigate' });
    return { self, dispatch, request, open };
  }

  async function installed(build) {
    const worker = startWorker(build);
    await worker.dispatch('install');
    await worker.dispatch('activate');
    fetched = [];
    return worker;
  }

  const bodyOf = async response => (await response).text();

  beforeEach(() => {
    caches = new FakeCacheStorage();
    online = true;
    responses = {};
    fetched = [];
  });

  test('installs the whole app and takes over', async () => {
    const { self } = await installed();
    expect(caches.get('rkk-app-v1').entries.size).toBe(BUILD.assets.length);
    expect(self.skipWaiting).toHaveBeenCalled();
    expect(self.clients.claim).toHaveBeenCalled();
  });

  test.each([
    ['a file is missing', '/logo.svg', () => new Response('', { status: 404 })],
    [
      'a file is answered with a page',
      '/logo.svg',
      () => respond('page', 'text/html'),
    ],
    [
      'a page belongs to another build',
      '/aniol',
      () => respond('"buildId":"b2"', 'text/html'),
    ],
  ])('does not install when %s, then resumes', async (_, url, response) => {
    responses[url] = response;
    const worker = startWorker();
    await expect(worker.dispatch('install')).rejects.toThrow();
    expect(worker.self.skipWaiting).not.toHaveBeenCalled();

    // Installing fails at once; downloads already under way still finish.
    await new Promise(resolve => setTimeout(resolve, 50));
    const stored = caches.get('rkk-app-v1').entries.size;
    expect(stored).toBe(BUILD.assets.length - 1);
    responses = {};
    fetched = [];
    await worker.dispatch('install');
    expect(fetched).toHaveLength(BUILD.assets.length - stored);
  });

  test('serves every known route offline without a request', async () => {
    const { open } = await installed();
    online = false;
    expect(await bodyOf(open('/?date=2026-01-01'))).toContain('page / ');
    for (const url of [
      '/aniol',
      '/aniol?date=2026-01-01',
      '/święty',
      `/${encodeURIComponent('święty'.normalize('NFD'))}`,
    ]) {
      expect(await bodyOf(open(url))).toContain('page /aniol ');
    }
    expect(await bodyOf(open('/czytania/czytanie'))).toContain(
      'page /czytania/czytanie ',
    );
    expect(fetched).toEqual([]);
  });

  test('asks the server about unknown routes, then falls back', async () => {
    const { open } = await installed();
    expect(await bodyOf(open('/nowa'))).toContain('page /nowa ');
    online = false;
    expect(await bodyOf(open('/nowa'))).toContain('page /aniol ');
    expect(await bodyOf(open('/a/b/c'))).toContain('page /_offline ');
    expect(await bodyOf(open('/%E0%A4%A'))).toContain('page /aniol ');
  });

  test('removes a trailing slash like the server', async () => {
    const { open } = await installed();
    const target = async url => (await open(url)).headers.get('location');
    expect((await open('/aniol/')).status).toBe(308);
    expect(await target('/aniol/?date=2026-01-01')).toBe(
      `${ORIGIN}/aniol?date=2026-01-01`,
    );
    expect(await target(`${ORIGIN}//evil.test/`)).toBe(`${ORIGIN}/evil.test`);
  });

  test('serves assets in either spelling', async () => {
    const { request } = await installed();
    online = false;
    expect(await bodyOf(request(CHUNK))).toBe('js');
    expect(await bodyOf(request(decodeURI(CHUNK)))).toBe('js');
    expect(await bodyOf(request('/logo.svg'))).toBe('svg');
  });

  test('leaves content, the API, other origins and writes alone', async () => {
    const { request } = await installed();
    for (const url of [
      '/content/manifest.json',
      '/content/custom.1.json',
      '/api/config',
      '/sw.js',
      'https://example.com/logo.svg',
      '/pwa/apple-splash-1-2.jpg',
    ]) {
      expect(await request(url)).toBeUndefined();
    }
    expect(await request('/logo.svg', { method: 'HEAD' })).toBeUndefined();
    expect(fetched).toEqual([]);
  });

  test('waits behind the next-pwa worker, then removes its caches', async () => {
    await caches
      .get('workbox-precache-v2-https://rkk.test/')
      .put(`${CHUNK}?__WB_REVISION__=abc`, respond('js', 'text/javascript'));
    caches.get('others');
    caches.get('not-ours');
    const { self, dispatch } = startWorker();
    await dispatch('install');
    expect(fetched).not.toContain(CHUNK); // copied
    expect(self.skipWaiting).not.toHaveBeenCalled();
    expect(await caches.keys()).toContain('others');

    await dispatch('activate');
    expect((await caches.keys()).sort()).toEqual([
      'not-ours',
      'rkk-app-v1',
      'rkk-meta',
    ]);
  });

  test('keeps the previous app for open pages, and only that', async () => {
    const release = version => ({
      ...BUILD,
      version,
      assets: BUILD.assets.map(asset =>
        asset[1] ? asset : [`/_next/static/${version}.js`, null],
      ),
    });
    await installed();
    const { request } = await installed(release('v2'));
    online = false;
    expect(await bodyOf(request(CHUNK))).toBe('js');

    online = true;
    const third = startWorker(release('v3'));
    await third.dispatch('install');
    expect(fetched).toEqual(['/_next/static/v3.js']); // the rest is copied
    await third.dispatch('activate');
    expect((await caches.keys()).sort()).toEqual([
      'rkk-app-v2',
      'rkk-app-v3',
      'rkk-meta',
    ]);
  });

  describe('when storage is full', () => {
    const LEGACY = 'workbox-precache-v2-https://rkk.test/';
    const appCaches = async () =>
      (await caches.keys()).filter(name => name.startsWith('rkk-app-')).sort();
    const release = version => ({ ...BUILD, version });

    test('still removes the next-pwa caches', async () => {
      caches.get(LEGACY);
      const { dispatch, self } = startWorker();
      await dispatch('install');
      caches.get('rkk-meta').writeError = new Error('QuotaExceededError');
      await dispatch('activate');
      expect(await caches.keys()).not.toContain(LEGACY);
      expect(self.clients.claim).toHaveBeenCalled();
    });

    test('never deletes the current or the previous app', async () => {
      await installed();
      caches.get('rkk-meta').writeError = new Error('QuotaExceededError');
      await installed(release('v2'));
      expect(await appCaches()).toEqual(['rkk-app-v1', 'rkk-app-v2']);
      await installed(release('v3'));
      expect(await appCaches()).toEqual(
        expect.arrayContaining(['rkk-app-v2', 'rkk-app-v3']),
      );

      caches.get('rkk-meta').writeError = null;
      await installed(release('v4'));
      await installed(release('v5'));
      expect(await appCaches()).toEqual(['rkk-app-v4', 'rkk-app-v5']);
    });

    test('keeps every app when the list is damaged', async () => {
      await installed();
      await installed(release('v2'));
      const meta = caches.get('rkk-meta');
      await meta.put('/__rkk/app-generations', new Response('{'));
      await installed(release('v3'));
      expect(await appCaches()).toHaveLength(3);
    });
  });

  test('removes leftover next-pwa caches on REPAIR, once active', async () => {
    const { dispatch, self } = await installed();
    caches.get('others');
    const repair = () => dispatch('message', { data: { type: 'REPAIR' } });
    self.serviceWorker = { state: 'installed' };
    await repair();
    expect(await caches.keys()).toContain('others');
    self.serviceWorker = { state: 'activated' };
    await repair();
    expect(await caches.keys()).not.toContain('others');
  });

  test('takes over an uncontrolled page on REPAIR, even offline', async () => {
    const { dispatch, self } = await installed();
    const repair = () => dispatch('message', { data: { type: 'REPAIR' } });
    self.clients.claim.mockClear();
    online = false;
    await repair();
    expect(self.clients.claim).toHaveBeenCalledTimes(1);

    // Refused while another worker is the active one; the rest still runs.
    self.clients.claim.mockRejectedValue(new Error('InvalidStateError'));
    await caches.delete('rkk-app-v1');
    online = true;
    await repair();
    expect(await caches.keys()).toContain('rkk-app-v1');
  });

  test('opens an unknown URL although the network hangs', async () => {
    const { open } = await installed();
    jest.useFakeTimers();
    try {
      let answer;
      responses['/nowa'] = () =>
        new Promise(resolve => {
          answer = resolve;
        });
      const response = open('/nowa');
      await jest.advanceTimersByTimeAsync(8_000);
      answer(respond('late', 'text/html'));
      const first = await Promise.race([response, 'still waiting']);
      expect(await bodyOf(first)).toContain('page /aniol ');
    } finally {
      jest.useRealTimers();
    }
  });

  test('repairs missing files and survives a failed repair', async () => {
    const { dispatch, open } = await installed();
    const repair = () => dispatch('message', { data: { type: 'REPAIR' } });
    await caches.delete('rkk-app-v1');
    online = false;
    await repair();
    online = true;
    await repair();
    online = false;
    expect(await bodyOf(open('/aniol'))).toContain('page /aniol ');
  });

  describe('when the content schema changes', () => {
    const newSchema = {
      ...BUILD,
      version: 'v2',
      content: { ...BUILD.content, schema: 2 },
    };

    beforeEach(async () => {
      await caches
        .get('rkk-meta')
        .put('/__rkk/content-s1', new Response('{"schema":1}'));
      caches.get('rkk-content-s1');
      caches.get('rkk-content-s0');
    });

    test('installs only with the complete new content', async () => {
      responses['/content/vol-1.1.json'] = () => new Response('damaged');
      const worker = startWorker(newSchema);
      await expect(worker.dispatch('install')).rejects.toThrow('vol-1');
      expect(caches.get('rkk-meta').paths()).toEqual(['/__rkk/content-s1']);

      responses = {};
      await worker.dispatch('install');
      await worker.dispatch('activate');
      expect(caches.get('rkk-content-s2').entries.size).toBe(2);
      const active = await caches.get('rkk-meta').match('/__rkk/content-s2');
      expect(await active.json()).toEqual(newSchema.content);
      expect(await caches.keys()).toContain('rkk-content-s1');
      expect(await caches.keys()).not.toContain('rkk-content-s0');
    });

    test('downloads no content when nothing is prepared yet', async () => {
      await caches.delete('rkk-meta');
      await startWorker(newSchema).dispatch('install');
      expect(fetched.some(url => url.startsWith('/content/'))).toBe(false);
    });
  });
});
