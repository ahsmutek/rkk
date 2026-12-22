import { createHash } from 'crypto';
import type { ContentManifest, ManifestBundle } from 'content/types';
import { FakeCacheStorage } from './fakeCaches';

type Store = typeof import('./contentStore');
type Bundles = Record<string, Record<string, string>>;
type Release = Readonly<{
  manifest: ContentManifest;
  files: Record<string, string>;
}>;

const CONTENT = 'rkk-content-s1';
const META = 'rkk-meta';
const ACTIVE = '/__rkk/content-s1';
const V1: Bundles = {
  advent: { jutrznia: 'advent 1' },
  lent: { jutrznia: 'lent 1' },
  custom: { święty: 'custom 1' },
  'vol-1': { czytanie: 'reading 1' },
};
const V2: Bundles = { ...V1, advent: { jutrznia: 'advent 2', nowa: 'nowa' } };

function release(bundles: Bundles, schema = 1): Release {
  const files: Record<string, string> = {};
  const infos: Record<string, ManifestBundle> = {};
  Object.entries(bundles).forEach(([name, texts]) => {
    const entries = Object.fromEntries(
      Object.entries(texts).map(([slug, code]) => [
        slug,
        { title: slug, code },
      ]),
    );
    const body = JSON.stringify({ schema, name, entries });
    const sha256 = createHash('sha256').update(body).digest('hex');
    const url = `/content/${name}.${sha256.slice(0, 16)}.json`;
    files[url] = body;
    infos[name] = {
      kind: 'season',
      url,
      sha256,
      bytes: body.length,
      slugs: Object.keys(texts),
    };
  });
  const version = Object.values(infos)
    .map(({ sha256 }) => sha256)
    .join();
  return { manifest: { schema, version, bundles: infos }, files };
}

describe('contentStore', () => {
  const v1 = release(V1);
  const v2 = release(V2);
  const globals = global as Record<string, unknown>;
  let caches: FakeCacheStorage;
  let server: Release | null;
  let requests: string[];
  /** Returns a replacement response, an error to throw, or nothing. */
  let intercept: (url: string) => Response | Error | undefined;

  /** A page load: module state is new, storage is kept. */
  function openPage(builtIn: ContentManifest = v1.manifest): Store {
    let store: Store;
    jest.isolateModules(() => {
      jest.doMock('generated/manifest.json', () => builtIn, { virtual: true });
      store = require('./contentStore');
    });
    return store;
  }

  const json = (body: string) =>
    new Response(body, {
      headers: { 'content-type': 'application/json; charset=UTF-8' },
    });
  const bundleRequests = () =>
    requests.filter(url => url !== '/content/manifest.json');
  const activeVersion = async () => {
    const response = await caches.get(META).match(ACTIVE);
    return response ? (await response.json()).version : null;
  };

  beforeEach(() => {
    caches = new FakeCacheStorage();
    globals.caches = caches;
    server = v1;
    requests = [];
    intercept = () => undefined;
    globals.fetch = jest.fn(async (url: string) => {
      requests.push(url);
      const replaced = intercept(url);
      if (replaced instanceof Error) throw replaced;
      if (replaced) return replaced;
      if (!server) throw new TypeError('Failed to fetch');
      if (url === '/content/manifest.json') {
        return json(JSON.stringify(server.manifest));
      }
      return server.files[url]
        ? json(server.files[url])
        : new Response('<html>', { status: 404 });
    });
  });

  afterEach(() => {
    delete globals.caches;
  });

  test('downloads everything once, then nothing', async () => {
    expect(await openPage().prepareOffline()).toBe('ready');
    expect(caches.get(CONTENT).paths().sort()).toEqual(
      Object.keys(v1.files).sort(),
    );
    expect(await activeVersion()).toBe(v1.manifest.version);

    requests = [];
    expect(await openPage().prepareOffline()).toBe('ready');
    expect(bundleRequests()).toEqual([]);
  });

  test('reads never-opened texts offline', async () => {
    await openPage().prepareOffline();
    server = null;
    const store = openPage();
    expect((await store.loadEntry('vol-1', 'czytanie')).code).toBe('reading 1');
    // Decomposed (NFD) spelling of the same slug.
    const entry = await store.loadEntry('custom', 'święty'.normalize('NFD'));
    expect(entry.code).toBe('custom 1');
  });

  test('shares one download between the open page and preparation', async () => {
    const store = openPage();
    const [first, second] = await Promise.all([
      store.loadEntry('advent', 'jutrznia'),
      store.loadEntry('advent', 'jutrznia'),
      store.prepareOffline(),
    ]);
    expect(first).toBe(second);
    expect(new Set(bundleRequests()).size).toBe(bundleRequests().length);
    expect(bundleRequests()[0]).toBe(v1.manifest.bundles.advent.url);
  });

  test('resumes an interrupted download', async () => {
    let allowed = 2;
    intercept = url =>
      url.includes('manifest') || allowed-- > 0
        ? undefined
        : new TypeError('Failed to fetch');
    expect(await openPage().prepareOffline()).toBe('partial');
    expect(await activeVersion()).toBeNull();
    expect(caches.get(CONTENT).entries.size).toBe(2);

    intercept = () => undefined;
    requests = [];
    expect(await openPage().prepareOffline()).toBe('ready');
    expect(bundleRequests()).toHaveLength(2);
  });

  test('downloads only what changed and keeps the previous set', async () => {
    await openPage().prepareOffline();
    server = v2;
    requests = [];
    const store = openPage();
    expect(await store.prepareOffline()).toBe('ready');
    expect(bundleRequests()).toEqual([v2.manifest.bundles.advent.url]);
    expect((await store.loadEntry('advent', 'jutrznia')).code).toBe('advent 2');
    expect(caches.get(CONTENT).paths()).toContain(
      v1.manifest.bundles.advent.url,
    );

    const v3 = release({ ...V2, advent: { jutrznia: 'advent 3' } });
    server = v3;
    await openPage().prepareOffline();
    const stored = caches.get(CONTENT).paths();
    expect(stored).toContain(v2.manifest.bundles.advent.url);
    expect(stored).not.toContain(v1.manifest.bundles.advent.url);
  });

  test.each([
    ['is interrupted', () => new TypeError('Failed to fetch')],
    ['is corrupt', () => json('{"schema":1}')],
    ['is an HTML page', () => new Response('<html>')],
    ['is missing', () => new Response('', { status: 404 })],
  ])('keeps the old set when an updated file %s', async (_, failure) => {
    await openPage().prepareOffline();
    server = v2;
    intercept = url =>
      url === v2.manifest.bundles.advent.url ? failure() : undefined;
    const store = openPage();
    expect(await store.prepareOffline()).toBe('partial');
    expect(await activeVersion()).toBe(v1.manifest.version);
    expect((await store.loadEntry('advent', 'jutrznia')).code).toBe('advent 1');
    expect(caches.get(CONTENT).paths()).not.toContain(
      v2.manifest.bundles.advent.url,
    );
  });

  test('replaces a damaged HTTP cache copy', async () => {
    const { url } = v1.manifest.bundles.advent;
    let damaged = true;
    intercept = requested => {
      const answer = requested === url && damaged ? json('{') : undefined;
      damaged = damaged && !answer;
      return answer;
    };
    const entry = await openPage().loadEntry('advent', 'jutrznia');
    expect(entry.code).toBe('advent 1');
    expect(globals.fetch).toHaveBeenLastCalledWith(
      url,
      expect.objectContaining({ cache: 'reload' }),
    );
  });

  test('keeps working when storage is full', async () => {
    await openPage().prepareOffline();
    server = v2;
    caches.get(CONTENT).writeError = new Error('QuotaExceededError');
    const store = openPage();
    expect(await store.prepareOffline()).toBe('partial');
    expect(await activeVersion()).toBe(v1.manifest.version);
    expect((await store.loadEntry('lent', 'jutrznia')).code).toBe('lent 1');

    caches = new FakeCacheStorage();
    globals.caches = caches;
    caches.get(CONTENT).writeError = new Error('QuotaExceededError');
    const entry = await openPage().loadEntry('advent', 'jutrznia');
    expect(entry.code).toBe('advent 2');
  });

  test('repairs evicted and damaged files', async () => {
    await openPage().prepareOffline();
    await caches.get(CONTENT).delete(v1.manifest.bundles.lent.url);
    requests = [];
    expect(await openPage().prepareOffline()).toBe('ready');
    expect(bundleRequests()).toEqual([v1.manifest.bundles.lent.url]);

    await caches
      .get(CONTENT)
      .put(v1.manifest.bundles.lent.url, new Response('{'));
    const entry = await openPage().loadEntry('lent', 'jutrznia');
    expect(entry.code).toBe('lent 1');
  });

  test('ignores content of another schema', async () => {
    await openPage().prepareOffline();
    server = release(V2, 2);
    requests = [];
    const store = openPage();
    expect(await store.prepareOffline()).toBe('ready');
    expect(bundleRequests()).toEqual([]);
    expect(await store.getManifest()).toEqual(v1.manifest);
  });

  test('fetchManifest answers null instead of rejecting', async () => {
    const store = openPage();
    expect(await store.fetchManifest()).toEqual(v1.manifest);
    server = release(V1, 2);
    expect(await store.fetchManifest()).toBeNull();
    server = null;
    expect(await store.fetchManifest()).toBeNull();
    intercept = () => json('not json');
    expect(await store.fetchManifest()).toBeNull();
    intercept = () => json('{"schema":1,"version":"x","bundles":{"a":null}}');
    expect(await store.fetchManifest()).toBeNull();
  });

  test('finds a slug that only the built-in manifest has', async () => {
    await openPage().prepareOffline();
    server = v2;
    const store = openPage(v2.manifest);
    expect((await store.loadEntry('advent', 'nowa')).code).toBe('nowa');
    // The active set stays in charge of what it has.
    expect((await store.loadEntry('advent', 'jutrznia')).code).toBe('advent 1');
  });

  test('finds a slug that only the server has', async () => {
    await openPage().prepareOffline();
    server = v2;
    const store = openPage(v1.manifest);
    expect((await store.loadEntry('advent', 'nowa')).code).toBe('nowa');
  });

  test('an old tab follows two updates made by another tab', async () => {
    const oldTab = openPage();
    await oldTab.prepareOffline();
    server = v2;
    await openPage().prepareOffline();
    const v3 = release({ ...V2, advent: { jutrznia: 'advent 3', inna: 'x' } });
    server = v3;
    await openPage().prepareOffline();

    server = null;
    expect(await oldTab.getManifest()).toEqual(v3.manifest);
    const entry = await oldTab.loadEntry('advent', 'jutrznia');
    expect(entry.code).toBe('advent 3');
  });

  test('asks for the manifest once when a file has left the server', async () => {
    server = v2;
    const store = openPage(v1.manifest);
    expect((await store.loadEntry('advent', 'jutrznia')).code).toBe('advent 2');
    expect(requests).toEqual([
      v1.manifest.bundles.advent.url,
      '/content/manifest.json',
      v2.manifest.bundles.advent.url,
    ]);
  });

  test('rejects an unavailable text and recovers later', async () => {
    server = null;
    const store = openPage();
    await expect(store.loadEntry('advent', 'jutrznia')).rejects.toThrow();
    server = v1;
    await expect(store.loadEntry('advent', 'brak')).rejects.toThrow('brak');
    expect((await store.loadEntry('advent', 'jutrznia')).code).toBe('advent 1');
  });

  test('works without Cache Storage or with it blocked', async () => {
    delete globals.caches;
    const store = openPage();
    expect(await store.prepareOffline()).toBe('unsupported');
    expect((await store.loadEntry('advent', 'jutrznia')).code).toBe('advent 1');

    globals.caches = { open: () => Promise.reject(new Error('SecurityError')) };
    const blocked = openPage();
    expect(await blocked.prepareOffline()).toBe('unsupported');
    expect((await blocked.loadEntry('lent', 'jutrznia')).code).toBe('lent 1');
  });

  test('works without crypto.subtle', async () => {
    const original = Object.getOwnPropertyDescriptor(global, 'crypto');
    Object.defineProperty(global, 'crypto', { value: {}, configurable: true });
    try {
      expect(await openPage().prepareOffline()).toBe('ready');
    } finally {
      delete globals.crypto;
      if (original) Object.defineProperty(global, 'crypto', original);
    }
  });

  test('two tabs take turns under the lock', async () => {
    let tail: Promise<unknown> = Promise.resolve();
    const original = Object.getOwnPropertyDescriptor(global, 'navigator');
    const request = (_: string, callback: () => Promise<unknown>) => {
      const result = tail.then(callback);
      tail = result;
      return result;
    };
    Object.defineProperty(global, 'navigator', {
      value: { locks: { request } },
      configurable: true,
    });
    try {
      const results = await Promise.all([
        openPage().prepareOffline(),
        openPage().prepareOffline(),
      ]);
      expect(results).toEqual(['ready', 'ready']);
      expect(bundleRequests()).toHaveLength(4);
    } finally {
      delete globals.navigator;
      if (original) Object.defineProperty(global, 'navigator', original);
    }
  });
});
