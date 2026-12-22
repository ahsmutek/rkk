// The numbers of spec section 18, measured the same way for both applications.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const br = data => zlib.brotliCompressSync(data).length;
const gz = data => zlib.gzipSync(data).length;
const read = file => fs.readFileSync(file);
const json = file => JSON.parse(read(file));
const files = directory =>
  fs.existsSync(directory)
    ? fs
        .readdirSync(directory, { recursive: true })
        .map(name => path.join(directory, name))
        .filter(f => fs.statSync(f).isFile())
    : [];
const sizes = buffers => ({
  raw: buffers.reduce((sum, b) => sum + b.length, 0),
  gzip: buffers.reduce((sum, b) => sum + gz(b), 0),
  brotli: buffers.reduce((sum, b) => sum + br(b), 0),
});

async function page(base, url) {
  const html = Buffer.from(await (await fetch(base + url)).arrayBuffer());
  const data =
    /<script id="__NEXT_DATA__" type="application\/json"[^>]*>(.*?)<\/script>/s.exec(
      html.toString(),
    )?.[1] || '';
  const props = JSON.stringify(JSON.parse(data).props);
  const scripts = [
    ...html
      .toString()
      .matchAll(
        /<script[^>]+src="(\/_next\/[^"]+\.js)"(?![^>]*noModule)[^>]*>/gi,
      ),
  ];
  const js = await Promise.all(
    scripts
      .filter(m => !/nomodule/i.test(m[0]))
      .map(async m =>
        Buffer.from(await (await fetch(base + m[1])).arrayBuffer()),
      ),
  );
  return {
    serializedProps: Buffer.byteLength(props),
    html: sizes([html]),
    initialJavaScript: sizes(js),
  };
}

function build(directory) {
  const next = path.join(directory, '.next');
  const prerender = json(path.join(next, 'prerender-manifest.json'));
  const isr = Object.entries(prerender.routes).filter(
    ([, route]) => route.initialRevalidateSeconds,
  );
  const pages = json(path.join(next, 'server/pages-manifest.json'));
  const functions = json(path.join(next, 'server/pages-manifest.json'));
  return {
    isrPrayerRoutes: isr.filter(([, r]) => r.srcRoute === '/[slug]').length,
    isrReadingRoutes: isr.filter(([, r]) => r.srcRoute === '/czytania/[slug]')
      .length,
    isrRoutesTotal: isr.length,
    generatedStaticPages: files(path.join(next, 'server/pages')).filter(f =>
      f.endsWith('.html'),
    ).length,
    runtimeServerDependencies: {
      apiRoutes: Object.keys(functions).filter(route =>
        route.startsWith('/api/'),
      ),
      isrRoutes: isr.length,
      serverRenderedPages: Object.entries(pages)
        .filter(
          ([route, file]) =>
            file.endsWith('.js') &&
            !route.startsWith('/api/') &&
            !/^\/(_app|_document|_error|404|500|\[slug\]|czytania|czytania\/\[slug\]|)$/.test(
              route,
            ),
        )
        .map(([route]) => route),
    },
    staticAssets: sizes(files(path.join(next, 'static')).map(read)),
  };
}

/** What the new application stores for offline use. */
function offlineContent(directory) {
  const manifest = json(path.join(directory, 'public/content/manifest.json'));
  const bundles = Object.values(manifest.bundles).map(b =>
    read(path.join(directory, 'public', b.url)),
  );
  const worker = read(path.join(directory, 'public/sw.js')).toString();
  const app = JSON.parse(/^const BUILD = (.*);$/m.exec(worker)[1]);
  return {
    content: sizes(bundles),
    documents: Object.values(manifest.bundles).reduce(
      (n, b) => n + b.slugs.length,
      0,
    ),
    resources: {
      applicationFiles: app.assets.length,
      contentBundles: bundles.length,
    },
  };
}

module.exports = { page, build, offlineContent };
