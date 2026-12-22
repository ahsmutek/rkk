// The first download going wrong: interrupted, resumed, evicted, storage full.
const { test, before, after } = require('node:test');
const assert = require('assert/strict');
const { BASE, SCHEMA } = require('../lib/env');
const {
  chromium,
  open,
  until,
  waitReady,
  prayerText,
  mainText,
  realErrors,
} = require('../lib/browser');

const BUNDLES = /\/content\/(?!manifest)/;
let browser;
before(async () => (browser = await chromium.launch()));
after(() => browser.close());

const stored = page =>
  page.evaluate(
    async SCHEMA => ({
      bundles: (await (await caches.open(`rkk-content-s${SCHEMA}`)).keys()).map(
        r => new URL(r.url).pathname,
      ),
      active: Boolean(
        await (
          await caches.open('rkk-meta')
        ).match(`/__rkk/content-s${SCHEMA}`),
      ),
    }),
    SCHEMA,
  );
const bundleCount = async () =>
  Object.keys(
    (await (await fetch(`${BASE}/content/manifest.json`)).json()).bundles,
  ).length;
const prayerShows = page =>
  until(async () => (await prayerText(page)).length > 300, {
    what: 'a prayer',
  });

test('interrupted download: the app is usable, nothing is called complete, resume fetches the rest', async () => {
  const { context, page, seen } = await open({ browser });
  let allowed = 4;
  await context.route(BUNDLES, route =>
    allowed-- > 0 ? route.fallback() : route.abort('internetdisconnected'),
  );
  await page.goto('/');
  await until(async () => (await stored(page)).bundles.length >= 3, {
    what: 'the first bundles',
  });
  await until(async () => allowed < -1, { what: 'the failures' });
  const partial = await stored(page);
  assert.equal(partial.active, false, 'an incomplete set must not be active');
  await page.goto('/wtorek-1-jutrznia');
  await until(async () => (await prayerText(page)).length > 20, {
    what: 'something on the prayer page',
  });

  await context.unroute(BUNDLES);
  const before = new Set((await stored(page)).bundles);
  const from = seen.requests.length;
  await page.reload();
  await waitReady(page);
  const fetched = seen.requests
    .slice(from)
    .map(r => new URL(r.url).pathname)
    .filter(p => BUNDLES.test(p));
  assert.deepEqual(
    fetched.filter(p => before.has(p)),
    [],
    'stored bundles were downloaded again',
  );
  await context.close();
});

test('regaining the connection resumes without a reload', async () => {
  const { context, page } = await open({ browser });
  await context.route(BUNDLES, route => route.abort('internetdisconnected'));
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await context.unroute(BUNDLES);
  await context.setOffline(false);
  await page.evaluate(() => (window.__same = true));
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await waitReady(page, { timeout: 75_000 });
  assert.equal(await page.evaluate(() => window.__same), true);
  await context.close();
});

test('evicted bundles are noticed and fetched again; offline there is a notice, no crash', async () => {
  const { context, page, seen } = await open({ browser });
  await page.goto('/');
  await waitReady(page);
  const evict = () =>
    page.evaluate(async SCHEMA => {
      const cache = await caches.open(`rkk-content-s${SCHEMA}`);
      for (const request of await cache.keys()) await cache.delete(request);
    }, SCHEMA);
  await evict();
  await context.setOffline(true);
  await page.goto('/benedykt-jutrznia');
  const offline = await until(
    async () => {
      const text = await prayerText(page);
      return /Jesteś offline/.test(text) || text.length > 300 ? text : null;
    },
    { what: 'the notice or a copy from the HTTP cache' },
  );
  await context.setOffline(false);
  await page.reload();
  await prayerShows(page);
  await waitReady(page);
  assert.ok(offline);
  assert.deepEqual(
    seen.errors.filter(e => !/Failed to load resource/.test(e)),
    [],
  );
  await context.close();
});

test('storage quota exceeded: still readable, not marked complete, no unhandled errors', async () => {
  const { context, page, seen } = await open({
    browser,
    serviceWorkers: 'block',
  });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Storage.overrideQuotaForOrigin', {
    origin: BASE,
    quotaSize: 1024,
  });
  await page.goto('/benedykt-jutrznia');
  await prayerShows(page);
  await page.waitForLoadState('networkidle');
  assert.equal((await stored(page)).active, false);
  assert.deepEqual(seen.errors, []);
  await context.close();
});

const WRONG = {
  'an HTML page': {
    contentType: 'text/html',
    body: '<!DOCTYPE html><title>portal</title><p>Zaloguj się do sieci</p>',
  },
  'HTML labelled as JSON': {
    contentType: 'application/json',
    body: '<!DOCTYPE html><p>Zaloguj</p>',
  },
  'truncated JSON': {
    contentType: 'application/json',
    body: '{"schema":1,"name":"custom","entr',
  },
  'valid JSON with another hash': {
    contentType: 'application/json',
    body: '{"schema":1,"name":"custom","entries":{}}',
  },
  'not found': { status: 404, contentType: 'text/plain', body: 'not found' },
};

for (const [name, response] of Object.entries(WRONG)) {
  test(`a bundle that arrives as ${name}: notice, not complete, recovers`, async () => {
    const { context, page, seen } = await open({ browser });
    await context.route('**/content/custom.*.json', route =>
      route.fulfill({ status: 200, ...response }),
    );
    await page.goto('/benedykt-jutrznia');
    await until(async () => /Jesteś offline/.test(await prayerText(page)), {
      what: 'the notice',
    });
    assert.doesNotMatch(await mainText(page), /Zaloguj|portal/);
    await until(
      async () =>
        (await stored(page)).bundles.length === (await bundleCount()) - 1,
      { what: 'the other bundles' },
    );
    assert.equal((await stored(page)).active, false);
    await context.unroute('**/content/custom.*.json');
    await page.getByRole('button', { name: 'Spróbuj ponownie' }).click();
    await prayerShows(page);
    await page.reload();
    await waitReady(page);
    assert.deepEqual(
      seen.errors.filter(e => !/Failed to load resource/.test(e)),
      [],
    );
    await context.close();
  });
}

test('a damaged stored bundle is replaced online and reported offline', async () => {
  const { context, page, seen } = await open({ browser });
  await page.goto('/');
  await waitReady(page);
  const damage = () =>
    page.evaluate(async SCHEMA => {
      const cache = await caches.open(`rkk-content-s${SCHEMA}`);
      const request = (await cache.keys()).find(r =>
        r.url.includes('/content/custom.'),
      );
      await cache.put(
        request,
        new Response('<!DOCTYPE html>', {
          headers: { 'content-type': 'text/html' },
        }),
      );
    }, SCHEMA);
  await damage();
  await page.goto('/benedykt-jutrznia');
  await prayerShows(page);
  await damage();
  await context.setOffline(true);
  await page.reload();
  await until(
    async () => {
      const text = await prayerText(page);
      return /Jesteś offline/.test(text) || text.length > 300;
    },
    { what: 'the notice or an intact copy' },
  );
  await context.setOffline(false);
  await page.reload();
  await prayerShows(page);
  await waitReady(page);
  assert.deepEqual(realErrors(seen), []);
  await context.close();
});

test('evicted application files are repaired on the next visit', async () => {
  const { context, page } = await open({ browser });
  await page.goto('/');
  await waitReady(page);
  const appFiles = () =>
    page.evaluate(async () => {
      const name = (await caches.keys()).find(n => n.startsWith('rkk-app-'));
      return (await (await caches.open(name)).keys()).map(r => r.url);
    });
  const complete = (await appFiles()).length;
  await page.evaluate(async () => {
    const cache = await caches.open(
      (await caches.keys()).find(n => n.startsWith('rkk-app-')),
    );
    for (const request of (await cache.keys()).slice(0, 15))
      await cache.delete(request);
  });
  await page.goto('/ustawienia');
  await until(async () => (await appFiles()).length === complete, {
    what: 'the repair',
    timeout: 30_000,
  });
  await context.setOffline(true);
  for (const url of [
    '/',
    '/inne',
    '/czytania',
    '/kalendarz',
    '/benedykt-jutrznia',
  ]) {
    await page.goto(url);
    await until(async () => (await mainText(page)).length > 100, {
      what: `${url} offline after repair`,
    });
  }
  await context.close();
});
