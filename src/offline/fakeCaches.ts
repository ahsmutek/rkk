/** In-memory Cache Storage for tests. */
const ORIGIN = 'https://rkk.test';

type Key = string | URL | Readonly<{ url: string }>;
type Options = Readonly<{ ignoreSearch?: boolean }>;

const toUrl = (key: Key) =>
  new URL(typeof key === 'object' && 'url' in key ? key.url : key, ORIGIN).href;
const withoutSearch = (url: string) => url.split('?')[0];

export class FakeCache {
  entries = new Map<string, Response>();
  /** Set to make every write fail, e.g. with a QuotaExceededError. */
  writeError: Error | null = null;

  async match(key: Key, { ignoreSearch = false }: Options = {}) {
    const url = toUrl(key);
    const found = Array.from(this.entries).find(([stored]) =>
      ignoreSearch
        ? withoutSearch(stored) === withoutSearch(url)
        : stored === url,
    );
    return found?.[1].clone();
  }

  async put(key: Key, response: Response) {
    if (this.writeError) {
      throw this.writeError;
    }
    const body = await response.arrayBuffer();
    this.entries.set(
      toUrl(key),
      new Response(body, { headers: response.headers }),
    );
  }

  async delete(key: Key) {
    return this.entries.delete(toUrl(key));
  }

  async keys() {
    return Array.from(this.entries.keys(), url => ({ url }));
  }

  paths() {
    return Array.from(this.entries.keys(), url => url.replace(ORIGIN, ''));
  }
}

export class FakeCacheStorage {
  stores = new Map<string, FakeCache>();

  async open(name: string) {
    return this.get(name);
  }

  async keys() {
    return Array.from(this.stores.keys());
  }

  async delete(name: string) {
    return this.stores.delete(name);
  }

  get(name: string): FakeCache {
    if (!this.stores.has(name)) {
      this.stores.set(name, new FakeCache());
    }
    return this.stores.get(name);
  }
}
