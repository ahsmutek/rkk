import builtInManifest from 'generated/manifest.json';
import { CONTENT_SCHEMA } from 'content/types';
import type {
  ContentBundle,
  ContentEntry,
  ContentManifest,
  ManifestBundle,
} from 'content/types';

export type PreparationResult = 'ready' | 'partial' | 'unsupported';

// These names and the pointer key are also used by src/sw/sw.js.
export const CONTENT_CACHE = `rkk-content-s${CONTENT_SCHEMA}`;
export const META_CACHE = 'rkk-meta';
export const ACTIVE_MANIFEST_KEY = `/__rkk/content-s${CONTENT_SCHEMA}`;
export const MANIFEST_URL = '/content/manifest.json';

const CONCURRENCY = 3;
const MANIFEST_TIMEOUT_MS = 15_000;
const BUNDLE_TIMEOUT_MS = 60_000;

type FetchedBundle = Readonly<{
  bundle: ContentBundle;
  /** Resolves to the storage error, if any; never rejects. */
  stored: Promise<unknown>;
}>;

class InvalidContentError extends Error {}
class MissingContentError extends Error {}

/** Only for when the stored one cannot be read; other tabs replace that. */
let lastActiveManifest: ContentManifest | null = null;
let preparation: Promise<PreparationResult> | null = null;
const parsedBundles = new Map<string, Promise<ContentBundle>>();
const downloads = new Map<string, Promise<FetchedBundle>>();

export function getBuiltInManifest(): ContentManifest {
  return builtInManifest as unknown as ContentManifest;
}

/** Null where Cache Storage is absent or blocked (http, private modes). */
async function openCache(name: string): Promise<Cache | null> {
  try {
    return typeof caches === 'undefined' ? null : await caches.open(name);
  } catch {
    return null;
  }
}

function isUsableManifest(value: unknown): value is ContentManifest {
  const manifest = value as ContentManifest | null;
  return (
    manifest?.schema === CONTENT_SCHEMA &&
    typeof manifest.version === 'string' &&
    typeof manifest.bundles === 'object' &&
    manifest.bundles !== null &&
    Object.values(manifest.bundles).every(
      ({ url, sha256, slugs }) =>
        url?.startsWith('/content/') && sha256 && Array.isArray(slugs),
    )
  );
}

async function readActiveManifest(): Promise<ContentManifest | null> {
  try {
    const meta = await openCache(META_CACHE);
    const response = await meta?.match(ACTIVE_MANIFEST_KEY);
    const manifest = response ? await response.json() : null;
    return isUsableManifest(manifest) ? manifest : null;
  } catch {
    return null;
  }
}

export async function getManifest(): Promise<ContentManifest> {
  lastActiveManifest = (await readActiveManifest()) ?? lastActiveManifest;
  return lastActiveManifest ?? getBuiltInManifest();
}

async function fetchWithTimeout<T>(
  url: string,
  cache: RequestCache,
  timeoutMs: number,
  read: (response: Response) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { cache, signal: controller.signal });
    if (!response.ok) {
      throw new MissingContentError(`${url}: HTTP ${response.status}`);
    }
    if (!/\bjson\b/.test(response.headers.get('content-type') ?? '')) {
      throw new InvalidContentError(`${url}: not JSON`);
    }
    return await read(response);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The server's manifest, or null if unreachable or of another schema.
 * Never rejects.
 */
export async function fetchManifest(): Promise<ContentManifest | null> {
  try {
    const manifest = await fetchWithTimeout(
      MANIFEST_URL,
      'no-store',
      MANIFEST_TIMEOUT_MS,
      response => response.json(),
    );
    return isUsableManifest(manifest) ? manifest : null;
  } catch {
    return null;
  }
}

async function matchesHash(bytes: ArrayBuffer, sha256: string) {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    return true;
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hex = Array.from(digest, byte => byte.toString(16).padStart(2, '0'));
  return hex.join('') === sha256;
}

function parseBundle(name: string, text: string): ContentBundle {
  const bundle = JSON.parse(text) as ContentBundle;
  if (
    bundle?.schema !== CONTENT_SCHEMA ||
    bundle.name !== name ||
    typeof bundle.entries !== 'object'
  ) {
    throw new InvalidContentError(`Bundle ${name} has an unexpected format`);
  }
  return bundle;
}

async function store(url: string, bytes: ArrayBuffer): Promise<unknown> {
  try {
    const cache = await openCache(CONTENT_CACHE);
    await cache?.put(
      url,
      new Response(bytes, { headers: { 'content-type': 'application/json' } }),
    );
    return null;
  } catch (error) {
    return error;
  }
}

async function fetchVerified(
  name: string,
  { url, sha256 }: ManifestBundle,
): Promise<FetchedBundle> {
  const attempt = (cache: RequestCache) =>
    fetchWithTimeout(url, cache, BUNDLE_TIMEOUT_MS, async response => {
      const bytes = await response.arrayBuffer();
      if (!(await matchesHash(bytes, sha256))) {
        throw new InvalidContentError(`${url}: hash mismatch`);
      }
      const bundle = parseBundle(name, new TextDecoder().decode(bytes));
      return { bundle, stored: store(url, bytes) };
    });

  try {
    return await attempt('default');
  } catch (error) {
    if (error instanceof InvalidContentError || error instanceof SyntaxError) {
      return attempt('reload'); // a damaged copy may sit in the HTTP cache
    }
    throw error;
  }
}

/** One download per URL at a time, shared by the open page and preparation. */
function download(name: string, info: ManifestBundle): Promise<FetchedBundle> {
  let current = downloads.get(info.url);
  if (!current) {
    current = fetchVerified(name, info).finally(() =>
      downloads.delete(info.url),
    );
    downloads.set(info.url, current);
  }
  return current;
}

async function readStoredBundle(
  name: string,
  url: string,
): Promise<ContentBundle | null> {
  const cache = await openCache(CONTENT_CACHE);
  try {
    const response = await cache?.match(url);
    return response ? parseBundle(name, await response.text()) : null;
  } catch {
    await cache?.delete(url).catch(() => false);
    return null;
  }
}

function loadBundle(name: string, info: ManifestBundle) {
  let current = parsedBundles.get(info.url);
  if (!current) {
    current = readStoredBundle(name, info.url).then(
      async stored => stored ?? (await download(name, info)).bundle,
    );
    parsedBundles.set(info.url, current);
    current.catch(() => parsedBundles.delete(info.url));
  }
  return current;
}

export async function loadEntry(
  bundleName: string,
  rawSlug: string,
): Promise<ContentEntry> {
  const slug = rawSlug.normalize('NFC');
  const tried = new Set<string>();
  let failure: unknown = new MissingContentError(
    `No text for ${bundleName}/${slug}`,
  );

  const tryManifest = async (manifest: ContentManifest | null) => {
    const info = manifest?.bundles[bundleName];
    if (!info?.slugs.includes(slug) || tried.has(info.url)) {
      return null;
    }
    tried.add(info.url);
    try {
      const { entries } = await loadBundle(bundleName, info);
      return Object.prototype.hasOwnProperty.call(entries, slug)
        ? entries[slug]
        : null;
    } catch (error) {
      failure = error;
      return null;
    }
  };

  const entry =
    (await tryManifest(await getManifest())) ??
    (await tryManifest(getBuiltInManifest())) ??
    (await tryManifest(await fetchManifest()));
  if (!entry) {
    throw failure;
  }
  return entry;
}

async function findMissing(cache: Cache, manifest: ContentManifest) {
  const stored = new Set(
    (await cache.keys()).map(({ url }) => new URL(url).pathname),
  );
  return Object.entries(manifest.bundles).filter(
    ([, { url }]) => !stored.has(url),
  );
}

async function downloadMissing(cache: Cache, manifest: ContentManifest) {
  const queue = await findMissing(cache, manifest);
  let stopped = false;

  const worker = async () => {
    for (let next = queue.shift(); next && !stopped; next = queue.shift()) {
      const [name, info] = next;
      try {
        // The open page may have stored it since the queue was built.
        if (!(await cache.match(info.url))) {
          stopped = Boolean(await (await download(name, info)).stored);
        }
      } catch (error) {
        // Go on after a bad file, but not without a network.
        stopped = !(
          error instanceof MissingContentError ||
          error instanceof InvalidContentError ||
          error instanceof SyntaxError
        );
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
}

async function activate(
  cache: Cache,
  meta: Cache,
  target: ContentManifest,
  previous: ContentManifest | null,
) {
  await meta.put(
    ACTIVE_MANIFEST_KEY,
    new Response(JSON.stringify(target), {
      headers: { 'content-type': 'application/json' },
    }),
  );
  lastActiveManifest = target;

  // Other open pages may still read the previous set.
  const keep = new Set(
    [target, previous].flatMap(manifest =>
      Object.values(manifest?.bundles ?? {}).map(({ url }) => url),
    ),
  );
  const obsolete = (await cache.keys()).filter(
    ({ url }) => !keep.has(new URL(url).pathname),
  );
  await Promise.all(obsolete.map(request => cache.delete(request)));
}

async function prepare(): Promise<PreparationResult> {
  const cache = await openCache(CONTENT_CACHE);
  const meta = await openCache(META_CACHE);
  if (!cache || !meta) {
    return 'unsupported';
  }
  try {
    const remote = await fetchManifest();
    const active = await readActiveManifest();
    const target = remote ?? active ?? getBuiltInManifest();

    await downloadMissing(cache, target);
    if ((await findMissing(cache, target)).length > 0) {
      return 'partial';
    }
    if (active?.version !== target.version) {
      await activate(cache, meta, target, active);
    }
    return 'ready';
  } catch {
    return 'partial';
  }
}

/** Stores the whole prayer book. Safe to call at any time and in many tabs. */
export function prepareOffline(): Promise<PreparationResult> {
  if (!preparation) {
    const locks = typeof navigator === 'undefined' ? null : navigator.locks;
    const run: Promise<PreparationResult> = locks
      ? locks.request('rkk-content', prepare)
      : prepare();
    preparation = run
      .catch(() => 'partial' as const)
      .finally(() => {
        preparation = null;
      });
  }
  return preparation;
}
