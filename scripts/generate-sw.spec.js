const fs = require('fs');
const os = require('os');
const path = require('path');
const { generateServiceWorker } = require('./generate-sw');

const PAGES = {
  '/': 'index',
  '/[slug]': '[slug]',
  '/_offline': '_offline',
  '/czytania': 'czytania',
  '/czytania/[slug]': 'czytania/[slug]',
  '/inne': 'inne',
  '/kalendarz': 'kalendarz',
  '/ustawienia': 'ustawienia',
};
const source = path.join(__dirname, '../src/sw/sw.js');

describe('generateServiceWorker', () => {
  let root;

  const write = (file, text) => {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  };
  const remove = file => fs.rmSync(path.join(root, file), { recursive: true });
  const readWorker = () =>
    fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8');
  const readBuild = () =>
    JSON.parse(/^const BUILD = (.*);$/m.exec(readWorker())[1]);
  const writeContent = version =>
    write(
      'public/content/manifest.json',
      JSON.stringify({
        schema: 1,
        version,
        bundles: {
          custom: {
            kind: 'custom',
            url: '/content/custom.1.json',
            slugs: ['święty', 'aniol'],
          },
          'vol-1': {
            kind: 'reading',
            url: '/content/vol-1.1.json',
            slugs: ['czytanie'],
          },
        },
      }),
    );
  const writePagesManifest = extra => {
    const pages = Object.entries(PAGES).map(([route, name]) => [
      route,
      `pages/${name}.html`,
    ]);
    write(
      '.next/server/pages-manifest.json',
      JSON.stringify({
        '/_app': 'pages/_app.js',
        '/404': 'pages/404.html',
        '/api/config': 'pages/api/config.js',
        ...Object.fromEntries(pages),
        ...extra,
      }),
    );
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'rkk-sw-'));
    write('src/sw/sw.js', fs.readFileSync(source, 'utf8'));
    write('.next/BUILD_ID', 'build1\n');
    write('.next/static/chunks/pages/[slug]-abc.js', 'js');
    write('.next/static/css/a.css', '@font-face{src:url(/fonts/lato.woff2)}');
    write('public/fonts/lato.woff2', 'font');
    write('public/fonts/OFL.txt', 'licence');
    write('public/logo.svg', '<svg/>');
    write('public/pwa/apple-splash-1-2.jpg', 'splash');
    write('public/.well-known/assetlinks.json', '{}');
    write('public/content/custom.1.json', '{}');
    write('public/content/vol-1.1.json', '{}');
    writeContent('c1');
    writePagesManifest();
    Object.values(PAGES).forEach(name =>
      write(
        `.next/server/pages/${name}.html`,
        '<link href="/pwa/apple-splash-1-2.jpg"/>' +
          '<script src="/_next/static/chunks/pages/%5Bslug%5D-abc.js"></script>' +
          '{"buildId":"build1"}',
      ),
    );
  });

  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  test('lists the app, and nothing that others store', () => {
    generateServiceWorker(root);
    const { assets, shells, buildId } = readBuild();
    const sourceOf = route => assets.find(([asset]) => asset === route)[2];
    expect(buildId).toBe('build1');
    expect(assets.map(([asset]) => asset)).toEqual(
      [
        ...Object.keys(PAGES),
        '/_next/static/chunks/pages/[slug]-abc.js',
        '/_next/static/css/a.css',
        '/fonts/lato.woff2',
        '/logo.svg',
      ].sort(),
    );
    expect(Object.keys(shells)).toEqual(Object.keys(PAGES));
    expect(sourceOf('/[slug]')).toBe('/aniol');
    expect(sourceOf('/czytania/[slug]')).toBe('/czytania/czytanie');
  });

  test('is deterministic, also with an older sw.js in place', () => {
    generateServiceWorker(root);
    const first = readWorker();
    generateServiceWorker(root);
    expect(readWorker()).toBe(first);
  });

  test('changes the version with any app file, not with prayers', () => {
    const { version } = generateServiceWorker(root);
    writeContent('c2');
    expect(generateServiceWorker(root).version).toBe(version);
    write('public/logo.svg', '<svg id="2"/>');
    expect(generateServiceWorker(root).version).not.toBe(version);
  });

  test.each([
    [
      'a referenced font is missing',
      () => remove('public/fonts/lato.woff2'),
      'Referenced but missing: /fonts/lato.woff2',
    ],
    [
      'a chunk is missing',
      () => remove('.next/static/chunks'),
      'Referenced but missing: /_next/static/chunks/pages/[slug]-abc.js',
    ],
    [
      'a page is missing',
      () => remove('.next/server/pages/inne.html'),
      'inne.html',
    ],
    [
      'a page is not static',
      () => writePagesManifest({ '/inne': 'pages/inne.js' }),
      '/inne is not a static page',
    ],
    [
      'a new page is not handled',
      () => writePagesManifest({ '/nowa': 'pages/nowa.html' }),
      'Not handled offline: /nowa',
    ],
    [
      'a page is left from another build',
      () => write('.next/BUILD_ID', 'build2'),
      'is not part of build build2',
    ],
    [
      'a bundle is missing',
      () => remove('public/content/vol-1.1.json'),
      'Missing content bundle /content/vol-1.1.json',
    ],
  ])('fails when %s', (_, damage, message) => {
    damage();
    expect(() => generateServiceWorker(root)).toThrow(message);
  });
});
