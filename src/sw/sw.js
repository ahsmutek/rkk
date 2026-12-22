/* Service worker source. scripts/generate-sw.js replaces the BUILD value after
   `next build` and writes public/sw.js. No imports, no build step. */
/**
 * version: hash naming the app cache
 * buildId: Next build id; every shell must contain it
 * assets:  [path, revision | null, url to fetch if it differs from path]
 * shells:  { '/kalendarz': path, '/[slug]': path, ... }
 * content: the content manifest, for known slugs and schema changes
 */
const BUILD = __BUILD__;

const APP_PREFIX = 'rkk-app-';
const APP_CACHE = APP_PREFIX + BUILD.version;
const CONTENT_PREFIX = 'rkk-content-s';
const META_CACHE = 'rkk-meta';
const GENERATIONS_KEY = '/__rkk/app-generations';
const activeManifestKey = schema => `/__rkk/content-s${schema}`;
const CONCURRENCY = 6;
const PAGE_TIMEOUT_MS = 8000;

// Left by the next-pwa worker that used to live at this URL.
const LEGACY_PRECACHE = 'workbox-precache';
const LEGACY_CACHES = [
  'start-url',
  'google-fonts-webfonts',
  'google-fonts-stylesheets',
  'static-font-assets',
  'static-image-assets',
  'next-image',
  'static-audio-assets',
  'static-video-assets',
  'static-js-assets',
  'static-style-assets',
  'next-data',
  'static-data-assets',
  'apis',
  'others',
  'cross-origin',
];
const isLegacyCache = name =>
  name.startsWith(LEGACY_PRECACHE) || LEGACY_CACHES.includes(name);

/** One spelling per path: `[slug]` = `%5Bslug%5D`, NFC, no trailing slash. */
function canonicalPath(pathname) {
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    // Malformed escape: matches nothing we know.
  }
  return decoded.normalize('NFC').replace(/(.)\/+$/, '$1');
}

const assetKey = (path, revision) =>
  encodeURI(path) + (revision ? `?rkk=${revision}` : '');
const ASSET_KEYS = new Map(
  BUILD.assets.map(([path, revision]) => [
    canonicalPath(path),
    assetKey(path, revision),
  ]),
);
const SHELL_PATHS = new Set(Object.values(BUILD.shells));

const slugsOf = isReading =>
  new Set(
    Object.values(BUILD.content.bundles)
      .filter(({ kind }) => (kind === 'reading') === isReading)
      .flatMap(({ slugs }) => slugs),
  );
const DYNAMIC_ROUTES = [
  ['/czytania/[slug]', /^\/czytania\/([^/]+)$/, slugsOf(true)],
  ['/[slug]', /^\/([^/]+)$/, slugsOf(false)],
];

/** Which shell renders a path, and whether this build knows the path. */
function findRoute(path) {
  if (Object.prototype.hasOwnProperty.call(BUILD.shells, path)) {
    return { shell: BUILD.shells[path], known: true };
  }
  for (const [route, pattern, slugs] of DYNAMIC_ROUTES) {
    const match = pattern.exec(path);
    if (match) {
      return { shell: BUILD.shells[route], known: slugs.has(match[1]) };
    }
  }
  return { shell: BUILD.shells['/_offline'], known: false };
}

const fromApp = async path =>
  (await caches.open(APP_CACHE)).match(ASSET_KEYS.get(path), {
    ignoreVary: true,
  });

/** Runs `job` over `items`, a few at a time. The first failure stops it all. */
async function forEachLimited(items, job) {
  const queue = [...items];
  let failed = false;
  const worker = async () => {
    while (queue.length > 0 && !failed) {
      try {
        await job(queue.shift());
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
}

// --- Installing the app ----------------------------------------------------

function hasExpectedType(path, response) {
  const type = response.headers.get('content-type') || '';
  if (SHELL_PATHS.has(path)) return type.includes('text/html');
  if (path.endsWith('.js')) return type.includes('javascript');
  if (path.endsWith('.css')) return type.includes('text/css');
  // An unknown one-segment URL is answered with the /[slug] page.
  return !type.includes('text/html');
}

async function fetchAsset([path, revision, source = path]) {
  const response = await fetch(encodeURI(source), {
    // Files without a revision have a content hash in their name.
    cache: revision ? 'no-cache' : 'default',
    credentials: 'same-origin',
  });
  if (!response.ok || response.redirected || !hasExpectedType(path, response)) {
    throw new Error(`Unusable response for ${path}`);
  }
  if (
    SHELL_PATHS.has(path) &&
    !(await response.clone().text()).includes(`"buildId":"${BUILD.buildId}"`)
  ) {
    throw new Error(`${path} belongs to another build`);
  }
  return response;
}

/** The same file in an older cache of ours or in the next-pwa precache. */
async function findExisting([path, revision]) {
  for (const name of await caches.keys()) {
    const isLegacy = name.startsWith(LEGACY_PRECACHE);
    if (name.startsWith(APP_PREFIX) || (isLegacy && !revision)) {
      const cache = await caches.open(name);
      const response = await cache.match(assetKey(path, revision), {
        ignoreVary: true,
        ignoreSearch: isLegacy, // Workbox adds ?__WB_REVISION__=
      });
      if (response && hasExpectedType(path, response)) return response;
    }
  }
  return null;
}

/** Stores every app file that is not stored yet, so it can also resume. */
async function completeAppCache() {
  const cache = await caches.open(APP_CACHE);
  await forEachLimited(BUILD.assets, async asset => {
    const key = assetKey(asset[0], asset[1]);
    if (await cache.match(key, { ignoreVary: true })) return;
    await cache.put(
      key,
      (await findExisting(asset)) || (await fetchAsset(asset)),
    );
  });
}

// --- Schema changes --------------------------------------------------------

async function storedSchemas() {
  const meta = await caches.open(META_CACHE);
  return (await meta.keys())
    .map(({ url }) => /^\/__rkk\/content-s(\d+)$/.exec(new URL(url).pathname))
    .filter(Boolean)
    .map(match => Number(match[1]));
}

async function sha256(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join(
    '',
  );
}

/**
 * The new app cannot read bundles of another schema. Someone who already has
 * the whole prayer book must not lose it, so the new set is part of installing.
 */
async function migrateContentSchema() {
  const { schema, bundles } = BUILD.content;
  const schemas = await storedSchemas();
  if (schemas.length === 0 || schemas.includes(schema)) return;

  const cache = await caches.open(CONTENT_PREFIX + schema);
  await forEachLimited(Object.values(bundles), async bundle => {
    if (await cache.match(bundle.url)) return;
    const response = await fetch(bundle.url);
    const bytes = await response.arrayBuffer();
    if (!response.ok || (await sha256(bytes)) !== bundle.sha256) {
      throw new Error(`Unusable response for ${bundle.url}`);
    }
    const headers = { 'content-type': 'application/json' };
    await cache.put(bundle.url, new Response(bytes, { headers }));
  });
  const meta = await caches.open(META_CACHE);
  await meta.put(
    activeManifestKey(schema),
    new Response(JSON.stringify(BUILD.content)),
  );
}

// --- Lifecycle -------------------------------------------------------------

const hasLegacyCaches = async () => (await caches.keys()).some(isLegacyCache);

async function install() {
  await completeAppCache();
  await migrateContentSchema();
  // Forcing out the next-pwa worker can block every navigation for minutes
  // while it finishes old requests. It is replaced on the next cold start.
  if (!(await hasLegacyCaches())) {
    self.skipWaiting();
  }
}

/** Needs no free storage, so it also works when the disk is full. */
async function deleteCaches(isObsolete) {
  const names = (await caches.keys()).filter(isObsolete);
  await Promise.all(names.map(name => caches.delete(name)));
}

/** Pages of the previous release may still read the previous schema. */
async function deleteObsoleteContent() {
  const isObsolete = schema => schema < BUILD.content.schema - 1;
  await deleteCaches(
    name =>
      name.startsWith(CONTENT_PREFIX) &&
      isObsolete(Number(name.slice(CONTENT_PREFIX.length))),
  );
  const meta = await caches.open(META_CACHE);
  const obsolete = (await storedSchemas()).filter(isObsolete);
  await Promise.all(
    obsolete.map(schema => meta.delete(activeManifestKey(schema))),
  );
}

async function readGenerations(meta) {
  try {
    const saved = await meta.match(GENERATIONS_KEY);
    return saved ? await saved.json() : [];
  } catch {
    return [];
  }
}

/** Keeps this app, the previous one, and any that the saved list lacks. */
async function deleteObsoleteApps() {
  const meta = await caches.open(META_CACHE);
  const saved = await readGenerations(meta);
  const older = saved.filter(name => name !== APP_CACHE);
  await deleteCaches(name => older.slice(1).includes(name));

  // An unlisted cache may be in use (the list could not be written then) or
  // belong to a newer worker. Listing it now lets the next release delete it.
  const unlisted = (await caches.keys()).filter(
    name =>
      name.startsWith(APP_PREFIX) &&
      name !== APP_CACHE &&
      !saved.includes(name),
  );
  const generations = [APP_CACHE, ...unlisted, ...older.slice(0, 1)];
  await meta.put(GENERATIONS_KEY, new Response(JSON.stringify(generations)));
}

async function activate() {
  // Separate steps: one that fails must not prevent the others or activation.
  await Promise.allSettled([
    deleteCaches(isLegacyCache),
    deleteObsoleteContent(),
    deleteObsoleteApps(),
  ]);
  await self.clients.claim();
}

async function repair() {
  // While another worker is active, the next-pwa caches are still in use.
  const { state } = self.serviceWorker || {};
  await Promise.allSettled([
    // A page that was loading while the first worker activated has none yet.
    self.clients.claim(),
    completeAppCache(), // offline or a newer deployment: tried again later
    !state || state === 'activated' ? deleteCaches(isLegacyCache) : null,
  ]);
}

self.addEventListener('install', event => event.waitUntil(install()));

self.addEventListener('activate', event => event.waitUntil(activate()));

self.addEventListener('message', event => {
  const type = event.data && event.data.type;
  if (type === 'REPAIR') {
    event.waitUntil(repair());
  }
});

// --- Requests --------------------------------------------------------------

async function respondToNavigation(request, url) {
  if (url.pathname !== '/' && url.pathname.endsWith('/')) {
    // As the server does. Leading slashes would make it another origin.
    const path = url.pathname.replace(/\/+$/, '').replace(/^\/+/, '/');
    return Response.redirect(new URL((path || '/') + url.search, url), 308);
  }
  const { shell, known } = findRoute(canonicalPath(url.pathname));
  if (known) {
    return (await fromApp(shell)) || fetchPage(request, shell);
  }
  return fetchPage(request, shell); // may exist in a newer deployment
}

/** The server's page, or the shell if there is no answer in time. */
async function fetchPage(request, shell) {
  const network = fetch(request);
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Timeout')), PAGE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([network, timeout]);
  } catch {
    const page =
      (await fromApp(shell)) || (await fromApp(BUILD.shells['/_offline']));
    if (!page) return network;
    network.catch(() => undefined); // too late to matter
    return page;
  } finally {
    clearTimeout(timer);
  }
}

async function respondWithAsset(request, path) {
  const current = ASSET_KEYS.has(path) && (await fromApp(path));
  if (current) return current;
  if (path.startsWith('/_next/static/')) {
    // A page opened before an update still needs its own chunks.
    for (const name of await caches.keys()) {
      if (name.startsWith(APP_PREFIX)) {
        const cache = await caches.open(name);
        const previous = await cache.match(encodeURI(path), {
          ignoreVary: true,
        });
        if (previous) return previous;
      }
    }
  }
  return fetch(request);
}

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (
    request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    /^\/(content|api)\//.test(url.pathname) ||
    url.pathname === '/sw.js'
  ) {
    return;
  }
  const path = canonicalPath(url.pathname);
  if (request.mode === 'navigate') {
    // A file opened on its own is not a page.
    if (!ASSET_KEYS.has(path) || SHELL_PATHS.has(path)) {
      event.respondWith(respondToNavigation(request, url));
      return;
    }
  }
  if (
    (ASSET_KEYS.has(path) && !SHELL_PATHS.has(path)) ||
    path.startsWith('/_next/static/')
  ) {
    event.respondWith(respondWithAsset(request, path));
  }
});
