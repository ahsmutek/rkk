// The two releases side by side: pages (text, key DOM, pixels), stored settings,
// public URLs and the calendar API. Meaningful while the content equals the old one.
const { test } = require('node:test');
const assert = require('assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const zlib = require('zlib');
const { PNG } = require('pngjs');
const pixelmatch = require('pixelmatch');
const { BASE, OUT, NOW } = require('../lib/env');
const { chromium, normalize } = require('../lib/browser');
const { catalogue } = require('../lib/data');
const { prayerUrl, readingUrl } = require('../lib/sweep');
const baseline = require('./lib/baseline');

const OLD = baseline.BASELINE_BASE;
const VIEWPORTS = {
  mobile: { width: 390, height: 844 },
  desktop: { width: 1280, height: 900 },
};
const PAGES = [
  '/',
  '/inne',
  '/czytania',
  '/kalendarz',
  '/ustawienia',
  '/wtorek-1-jutrznia',
  '/wtorek-1-w-ciagu-dnia',
  '/wtorek-1-nieszpory',
  '/wtorek-1-kompleta',
  '/niedziela-1-nieszpory',
  '/niedziela-1-kompleta-1',
  '/sobota-1-jutrznia',
  '/narodzenie-panskie-wigilia',
  '/droga-krzyzowa',
  '/benedykt-jutrznia',
  '/lucenarium-1',
  '/iubilate-domino',
  '/czytania/epifania-w-kanie',
  '/czytania/1-niedziela-adwentu-rok-b',
  '/czytania/1-niedziela-przygotowania-paschalnego-rok-a',
].map(url => ({ url, at: NOW }));
for (const [url, at] of [
  ['/', '2026-12-19T14:59:00'],
  ['/', '2026-12-19T15:01:00'],
  ['/', '2026-12-25T12:00:00'],
  ['/?date=2026-04-05', NOW],
  ['/?date=2026-04-03', NOW],
])
  PAGES.push({ url, at });

const context = (browser, base, options) =>
  browser.newContext({
    baseURL: base,
    locale: 'pl-PL',
    timezoneId: 'Europe/Warsaw',
    colorScheme: 'light',
    serviceWorkers: 'block',
    ...options,
  });

/** Web fonts off on both sides, so that both use the same system fonts. */
const withoutWebFonts = async target => {
  await target.route(/fonts\.(googleapis|gstatic)\.com/, route =>
    route.fulfill({ status: 200, contentType: 'text/css', body: '' }),
  );
  await target.route(/\/fonts\/|\.(woff2?|ttf)(\?|$)/, route =>
    route.fulfill({ status: 200, contentType: 'font/woff2', body: '' }),
  );
};

function extract() {
  const q = (selector, f) => [...document.querySelectorAll(selector)].map(f);
  return {
    title: document.title,
    html: {
      lang: document.documentElement.lang,
      class: document.documentElement.className,
      style: document.documentElement.getAttribute('style'),
    },
    headings: q(
      'main h1, main h2, main h3',
      e => `${e.tagName} ${e.innerText}`,
    ),
    links: q('main a', e => [e.textContent, e.getAttribute('href')]),
    buttons: q(
      'main button, main [role=button]',
      e => e.textContent + (e.disabled ? ' (disabled)' : ''),
    ),
    images: q('main img', e => e.getAttribute('src')),
    text: (document.querySelector('main') || document.body).innerText,
  };
}

// Intended differences: reading links used to contain the build path, and every
// link on a ?date page now carries the date.
const clean = page => ({
  ...page,
  links: page.links.map(([text, href]) => [
    normalize(text),
    href
      ?.replace(/^.*\/src\/data\/readings\/vol-\d\//, 'czytania/')
      .replace(/^\/czytania\//, 'czytania/')
      .replace(/\?date=.*$/, ''),
  ]),
  // Each version of Next.js computes the hash in a file name in its own way.
  images: page.images.map(src =>
    src.replace(/^(\/_next\/static\/media\/[^/.]+)\.[^/.]+\./, '$1.'),
  ),
  headings: page.headings.map(normalize),
  buttons: page.buttons.map(normalize),
  text: normalize(page.text),
});

async function capture(browser, base, { url, at }, viewport) {
  const target = await context(browser, base, { viewport });
  await withoutWebFonts(target);
  const page = await target.newPage();
  await page.clock.setFixedTime(new Date(at));
  await page.goto(url);
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  const dom = clean(await page.evaluate(extract));
  const shot = PNG.sync.read(
    await page.screenshot({
      fullPage: true,
      animations: 'disabled',
      caret: 'hide',
    }),
  );
  await target.close();
  return { dom, shot };
}

test('text, key DOM and pixels of the two releases match', async () => {
  const browser = await chromium.launch({
    args: ['--font-render-hinting=none'],
  });
  const jobs = Object.entries(VIEWPORTS).flatMap(([name, viewport]) =>
    PAGES.map(page => ({ name, viewport, page })),
  );
  const differences = [];
  const worker = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const label = `${job.name} ${job.page.url} at ${job.page.at}`;
      const [old, now] = [
        await capture(browser, OLD, job.page, job.viewport),
        await capture(browser, BASE, job.page, job.viewport),
      ];
      for (const key of Object.keys(now.dom)) {
        if (JSON.stringify(old.dom[key]) === JSON.stringify(now.dom[key]))
          continue;
        const [a, b] =
          key === 'text'
            ? [old.dom.text.split('\n'), now.dom.text.split('\n')]
            : [[].concat(old.dom[key]), [].concat(now.dom[key])];
        const i = a.findIndex(
          (line, n) => JSON.stringify(line) !== JSON.stringify(b[n]),
        );
        differences.push(
          `${label} ${key}[${i}]: ${JSON.stringify(a[i])} -> ${JSON.stringify(
            b[i],
          )}`,
        );
      }
      const { width, height } = now.shot;
      let pixels = 'size';
      let diff;
      if (width === old.shot.width && height === old.shot.height) {
        diff = new PNG({ width, height });
        pixels = pixelmatch(
          old.shot.data,
          now.shot.data,
          diff.data,
          width,
          height,
          { threshold: 0.1 },
        );
      }
      if (pixels) {
        const stem = path.join(
          OUT,
          'visual',
          `${job.name}-${job.page.url}-${job.page.at}`.replace(
            /[^\w.-]+/g,
            '_',
          ),
        );
        fs.mkdirSync(path.join(OUT, 'visual'), { recursive: true });
        fs.writeFileSync(`${stem}.old.png`, PNG.sync.write(old.shot));
        fs.writeFileSync(`${stem}.new.png`, PNG.sync.write(now.shot));
        if (diff) fs.writeFileSync(`${stem}.diff.png`, PNG.sync.write(diff));
        differences.push(
          `${label} pixels: ${
            pixels === 'size'
              ? `${old.shot.width}x${old.shot.height} -> ${width}x${height}`
              : pixels
          }`,
        );
      }
    }
  };
  await Promise.all([worker(), worker()]);
  await browser.close();
  assert.deepEqual(differences.sort(), []);
});

/** The same clicks on a settings page, with what is stored after each. */
async function settingsSteps(browser, base) {
  const target = await context(browser, base);
  const page = await target.newPage();
  await page.clock.setFixedTime(new Date(NOW));
  await page.goto('/ustawienia');
  await page.waitForLoadState('networkidle');
  const click = name => page.getByRole('button', { name, exact: true }).click();
  const box = n =>
    page.locator('label:has(input[type=checkbox])').nth(n).click();
  const actions = {
    initial: async () => {},
    'font+': () => click('+'),
    'font--': async () => {
      await click('-');
      await click('-');
    },
    serif: () => click('NotoSerif'),
    lato: () => click('Lato'),
    dark: async () => {
      await click('NotoSerif');
      await click('Przełącz na ciemny');
    },
    'toggle-intercessions': () => box(0),
    'toggle-examination': () => box(1),
    'after-reload': async () => {
      await page.reload();
      await page.waitForLoadState('networkidle');
    },
    reset: () => click('Resetuj ustawienia'),
  };
  const steps = [];
  for (const [step, act] of Object.entries(actions)) {
    await act();
    await page.waitForTimeout(200);
    steps.push({
      step,
      ...(await page.evaluate(() => ({
        ls: Object.fromEntries(
          Object.keys(localStorage)
            .sort()
            .map(k => [k, localStorage.getItem(k)]),
        ),
        htmlClass: document.documentElement.className,
        htmlStyle: document.documentElement.getAttribute('style'),
      }))),
    });
  }
  await target.close();
  return steps;
}

test('settings are stored under the same keys with the same values', async () => {
  const browser = await chromium.launch();
  try {
    assert.deepEqual(
      await settingsSteps(browser, BASE),
      await settingsSteps(browser, OLD),
    );
  } finally {
    await browser.close();
  }
});

test('every address the old release answered is still answered, without redirects', async () => {
  const old = catalogue(path.join(baseline.directory(), 'src/data'));
  const queue = [
    '/',
    '/inne',
    '/czytania',
    '/kalendarz',
    '/ustawienia',
    '/api/config',
    '/manifest.json',
    '/sw.js',
    ...old.prayerSlugs.map(prayerUrl),
    ...[...old.readings.keys()].map(readingUrl),
  ];
  const lost = [];
  let answered = 0;
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (queue.length) {
        const url = queue.shift();
        const before = await fetch(OLD + url, { redirect: 'manual' });
        await before.arrayBuffer();
        if (before.status !== 200) continue;
        answered += 1;
        const after = await fetch(BASE + url, { redirect: 'manual' });
        await after.arrayBuffer();
        if (after.status !== 200) lost.push(`${after.status} ${url}`);
      }
    }),
  );
  assert.deepEqual(lost, []);
  assert.ok(answered > 250, `the old release answered only ${answered}`);
});

const VOLATILE = ['date', 'connection', 'keep-alive', 'transfer-encoding'];

function call(base, { method = 'GET', headers = {} }) {
  return new Promise((resolve, reject) => {
    http
      .request(`${base}/api/config`, { method, headers }, response => {
        const chunks = [];
        response.on('data', chunk => chunks.push(chunk));
        response.on('end', () => {
          let body = Buffer.concat(chunks);
          if (body.length && response.headers['content-encoding'] === 'gzip')
            body = zlib.gunzipSync(body);
          const kept = Object.entries(response.headers).filter(
            ([name]) => !VOLATILE.includes(name),
          );
          resolve({
            status: response.statusCode,
            headers: Object.fromEntries(kept.sort()),
            body: crypto.createHash('sha256').update(body).digest('hex'),
          });
        });
      })
      .on('error', reject)
      .end();
  });
}

test('/api/config answers exactly as before', async () => {
  const etag = (await call(OLD, {})).headers.etag;
  const origin = 'https://example.com';
  const requests = [
    {},
    { method: 'HEAD' },
    { method: 'OPTIONS' },
    { method: 'POST' },
    { method: 'PUT' },
    { headers: { Origin: origin } },
    {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'content-type',
      },
    },
    { headers: { 'Accept-Encoding': 'gzip, br' } },
    { headers: { 'If-None-Match': etag } },
  ];
  for (const request of requests) {
    assert.deepEqual(
      await call(BASE, request),
      await call(OLD, request),
      JSON.stringify(request),
    );
  }
});
