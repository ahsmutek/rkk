// An installation of the REAL previous application receives the new one.
const { test } = require('node:test');
const assert = require('assert/strict');
const { BASE } = require('../lib/env');
const baseline = require('./lib/baseline');
const {
  until,
  waitReady,
  mainText,
  prayerText,
  unexpectedFailures,
  writeResult,
} = require('../lib/browser');
const { deployment } = require('../lib/swap');
const { plan, sweep, fromSources } = require('../lib/sweep');

const SETTINGS = {
  fontSize: '22',
  fontFamily: 'NotoSerif, serif',
  theme: 'dark',
  optionalContent: '{"examinationOfConscience":true,"intercessions":false}',
};
const LEGACY =
  /workbox|^(start-url|google-fonts-|static-|next-image|next-data|apis$|others$|cross-origin$)/;
const settings = page => page.evaluate(() => ({ ...localStorage }));
const cacheNames = page => page.evaluate(() => caches.keys());
const timed = async (what, action, limit = 10_000) => {
  const from = Date.now();
  await action();
  assert.ok(Date.now() - from < limit, `${what} took ${Date.now() - from} ms`);
};

test('old installation -> new build: no stall or reload loop, settings kept, everything offline', async () => {
  const app = deployment(4106);
  try {
    await app.deploy(baseline.directory());
    let { page } = await app.launch();
    await page.goto('/');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await until(
      () => page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
      { what: 'old worker' },
    );
    await page.goto('/benedykt-jutrznia');
    // Saved afterwards: the old prayer pages themselves overwrite optionalContent.
    await page.goto('/ustawienia');
    await page.evaluate(
      values =>
        Object.entries(values).forEach(([k, v]) => localStorage.setItem(k, v)),
      SETTINGS,
    );
    assert.ok(
      (await cacheNames(page)).some(name =>
        name.startsWith('workbox-precache'),
      ),
    );

    await app.deploy(process.env.E2E_BUILD_DIR);
    let session = await app.launch();
    page = session.page;
    // The old worker may answer with the old page. Its first tap then finds its
    // data gone and Next.js loads the address once. Nothing else may reload.
    const documents = [];
    // The new worker waits, so it must not take over an open page.
    await page.addInitScript(() => {
      window.__claims = 0;
      navigator.serviceWorker.addEventListener(
        'controllerchange',
        () => window.__claims++,
      );
    });
    page.on('domcontentloaded', () =>
      documents.push(new URL(page.url()).pathname),
    );
    await timed('first open', () => page.goto('/'));
    await timed('first render', () =>
      until(async () => (await page.locator('main a').count()) > 10, {
        what: 'home',
        timeout: 20_000,
      }),
    );
    let tapped;
    await timed('tap a prayer', async () => {
      const link = page
        .getByRole('link', { name: 'jutrznia', exact: true })
        .first();
      tapped = await link.getAttribute('href');
      await link.click();
      await until(
        async () =>
          new URL(page.url()).pathname === tapped &&
          (await prayerText(page)).length > 300,
        { what: 'the prayer', timeout: 20_000 },
      );
    });
    await timed('full load while the old worker controls', () =>
      page.goto('/inne'),
    );
    await page.waitForTimeout(5000);
    assert.deepEqual(
      await page.evaluate(async () => ({
        waiting: (await navigator.serviceWorker.getRegistration()).waiting
          ?.state,
        claims: window.__claims,
      })),
      { waiting: 'installed', claims: 0 },
    );
    const expected =
      documents.length === 3 ? ['/', tapped, '/inne'] : ['/', '/inne'];
    assert.deepEqual(documents, expected, 'reloads nobody asked for');
    writeResult('migration', { documentsLoaded: documents });

    // Closed and opened again: the new worker takes over.
    session = await app.launch();
    page = session.page;
    await timed('second open', () => page.goto('/'));
    await waitReady(page);
    await until(
      async () => !(await cacheNames(page)).some(name => LEGACY.test(name)),
      { what: 'legacy caches to go', timeout: 30_000 },
    );
    assert.deepEqual(await settings(page), SETTINGS);
    assert.match(
      await page.evaluate(() => document.documentElement.className),
      /dark/,
    );

    // The sweep compares with the default content, so restore that choice first.
    const defaults = '{"examinationOfConscience":false,"intercessions":true}';
    await page.evaluate(
      value => localStorage.setItem('optionalContent', value),
      defaults,
    );
    session = await app.launch();
    page = session.page;
    await app.stop();
    await page.clock.install({ time: new Date('2026-12-22T10:00:00') });
    await timed('offline start', () => page.goto('/'));
    await until(async () => (await mainText(page)).includes('Tydzień'), {
      what: 'home offline',
    });
    // The plan reads the calendar from the shared server, outside the browser.
    const { failures } = await sweep(page, await plan(BASE), fromSources);
    assert.deepEqual(failures, []);
    assert.deepEqual(await settings(page), {
      ...SETTINGS,
      optionalContent: defaults,
    });
    // The server is gone, so the check for something newer is refused.
    assert.deepEqual(
      session.seen.errors.filter(
        e => !/Failed to load resource: net::ERR_CONNECTION_REFUSED/.test(e),
      ),
      [],
    );
    assert.deepEqual(unexpectedFailures(session.seen), []);
  } finally {
    await app.dispose();
  }
});

test('a full disk does not keep the old caches alive', async () => {
  const app = deployment(4115);
  try {
    await app.deploy(baseline.directory());
    const { context, page: first } = await app.launch();
    await first.goto('/');
    await until(
      () => first.evaluate(() => Boolean(navigator.serviceWorker.controller)),
      { what: 'old worker' },
    );
    await until(
      async () =>
        (await cacheNames(first)).some(name =>
          name.startsWith('workbox-precache'),
        ),
      { what: 'old precache' },
    );

    await app.deploy(process.env.E2E_BUILD_DIR);
    const page = await context.newPage();
    await page.goto('/benedykt-jutrznia');
    await until(
      () =>
        page.evaluate(async () =>
          Boolean((await navigator.serviceWorker.getRegistration()).waiting),
        ),
      { what: 'the new worker to wait behind the old one', timeout: 60_000 },
    );

    // Less room than is already used, set from a tab that stays open.
    const spare = await context.newPage();
    await spare.goto('about:blank');
    const { usage } = await page.evaluate(() => navigator.storage.estimate());
    const cdp = await context.newCDPSession(spare);
    await cdp.send('Storage.overrideQuotaForOrigin', {
      origin: app.base,
      quotaSize: Math.max(1, usage - 200_000),
    });
    const refused = await page.evaluate(async () => {
      const cache = await caches.open('e2e-probe');
      const result = await cache
        .put('/e2e-probe', new Response('x'.repeat(100_000)))
        .then(
          () => 'stored',
          error => error.name,
        );
      await caches.delete('e2e-probe');
      return result;
    });
    assert.equal(refused, 'QuotaExceededError', 'the storage is not full');
    await first.close();
    await page.close();

    const next = await context.newPage();
    await next.goto('/');
    await until(
      async () => !(await cacheNames(next)).some(name => LEGACY.test(name)),
      { what: 'legacy caches to go', timeout: 60_000 },
    );
    await cdp.send('Storage.overrideQuotaForOrigin', { origin: app.base });
  } finally {
    await app.dispose();
  }
});
