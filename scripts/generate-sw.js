/* Runs after `next build`: lists the app's files and writes public/sw.js. */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROUTES = [
  '/',
  '/[slug]',
  '/_offline',
  '/czytania',
  '/czytania/[slug]',
  '/inne',
  '/kalendarz',
  '/ustawienia',
];
const NOT_CACHED = [
  /^\/content\//, // stored by the page, see src/offline
  /^\/pwa\/apple-splash-/, // iOS reads these while installing
  /^\/sw\.js(\.map)?$/,
  /^\/(workbox|worker|fallback)-[^/]*\.js(\.map)?$/, // next-pwa leftovers
  /\/\./,
  /\.txt$/,
];

const hash = data => crypto.createHash('sha256').update(data).digest('hex');

function listFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? listFiles(file) : [file];
  });
}

const toUrlPath = (base, file) =>
  `/${path.relative(base, file).split(path.sep).join('/')}`;

const byPath = ([a], [b]) => (a < b ? -1 : a > b ? 1 : 0);

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function firstSlug(content, isReading) {
  const slugs = Object.values(content.bundles)
    .filter(({ kind }) => (kind === 'reading') === isReading)
    .flatMap(bundle => bundle.slugs)
    .sort();
  if (slugs.length === 0) {
    throw new Error('The content manifest has no slugs');
  }
  return slugs[0];
}

/** Each page must be one static HTML file. */
function collectShells(root, buildId, content) {
  const serverDirectory = path.join(root, '.next/server');
  const pages = readJson(path.join(serverDirectory, 'pages-manifest.json'));
  const unexpected = Object.keys(pages).filter(
    route =>
      !ROUTES.includes(route) &&
      !route.startsWith('/api/') &&
      !['/_app', '/_document', '/_error', '/404', '/500'].includes(route),
  );
  if (unexpected.length > 0) {
    throw new Error(`Not handled offline: ${unexpected.join(', ')}`);
  }
  return ROUTES.map(route => {
    if (!pages[route] || !pages[route].endsWith('.html')) {
      throw new Error(`${route} is not a static page`);
    }
    const html = fs.readFileSync(path.join(serverDirectory, pages[route]));
    if (!html.includes(`"buildId":"${buildId}"`)) {
      throw new Error(`${route} is not part of build ${buildId}`);
    }
    const source = route.includes('[slug]')
      ? route.replace('[slug]', firstSlug(content, route !== '/[slug]'))
      : route;
    return { route, html: html.toString(), revision: hash(html), source };
  });
}

/** Files that the pages and stylesheets ask for must be in the list. */
function checkReferences(sources, assets) {
  const listed = new Set(assets.map(([asset]) => asset));
  const patterns = [
    /(?:src|href)="(\/[^"/][^"]*\.[a-z0-9]+)"/g,
    /url\(["']?(\/[^"')/][^"')]*)["']?\)/g,
  ];
  const missing = new Set();
  for (const source of sources) {
    for (const pattern of patterns) {
      for (const [, reference] of source.matchAll(pattern)) {
        const asset = decodeURI(reference.split(/[?#]/)[0]);
        if (
          !listed.has(asset) &&
          !NOT_CACHED.some(excluded => excluded.test(asset))
        ) {
          missing.add(asset);
        }
      }
    }
  }
  if (missing.size > 0) {
    throw new Error(`Referenced but missing: ${[...missing].join(', ')}`);
  }
}

function describeBuild(root) {
  const buildId = fs
    .readFileSync(path.join(root, '.next/BUILD_ID'), 'utf8')
    .trim();
  const publicDirectory = path.join(root, 'public');
  const content = readJson(path.join(publicDirectory, 'content/manifest.json'));
  for (const { url } of Object.values(content.bundles)) {
    if (!fs.existsSync(path.join(publicDirectory, url))) {
      throw new Error(`Missing content bundle ${url}`);
    }
  }

  const shells = collectShells(root, buildId, content);
  const buildFiles = listFiles(path.join(root, '.next/static'));
  const assets = [
    ...buildFiles.map(file => [
      `/_next${toUrlPath(path.join(root, '.next'), file)}`,
      null,
    ]),
    ...listFiles(publicDirectory)
      .map(file => [toUrlPath(publicDirectory, file), file])
      .filter(([url]) => !NOT_CACHED.some(excluded => excluded.test(url)))
      .map(([url, file]) => [url, hash(fs.readFileSync(file)).slice(0, 16)]),
    ...shells.map(({ route, revision, source }) =>
      [route, revision.slice(0, 16), source].slice(0, source === route ? 2 : 3),
    ),
  ].sort(byPath);

  checkReferences(
    [
      ...shells.map(({ html }) => html),
      ...buildFiles
        .filter(file => file.endsWith('.css'))
        .map(file => fs.readFileSync(file, 'utf8')),
    ],
    assets,
  );

  return {
    buildId,
    assets,
    shells: Object.fromEntries(shells.map(({ route }) => [route, route])),
    content,
  };
}

function generateServiceWorker(root) {
  const build = describeBuild(root);
  const source = fs.readFileSync(path.join(root, 'src/sw/sw.js'), 'utf8');
  if (source.split('__BUILD__').length !== 2) {
    throw new Error('src/sw/sw.js must contain __BUILD__ exactly once');
  }
  const { content, ...app } = build;
  const version = hash(JSON.stringify(app)).slice(0, 16);
  const output = source.replace('__BUILD__', () =>
    JSON.stringify({ version, ...build }),
  );
  fs.writeFileSync(path.join(root, 'public/sw.js'), output);
  return { version, files: build.assets.length, content: content.version };
}

module.exports = { generateServiceWorker };

if (require.main === module) {
  const { version, files } = generateServiceWorker(process.cwd());
  process.stdout.write(`Service worker ${version}: ${files} files\n`);
}
