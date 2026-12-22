// A release whose content format changes: nobody loses the prayer book on the way.
const { test } = require('node:test');
const assert = require('assert/strict');
const { SCHEMA } = require('../lib/env');
const {
  until,
  waitReady,
  mainText,
  prayerText,
  push,
} = require('../lib/browser');
const { deployment } = require('../lib/swap');

const state = page =>
  page.evaluate(async schema => {
    const meta = await caches.open('rkk-meta');
    const count = async name =>
      (await caches.has(name))
        ? (await (await caches.open(name)).keys()).length
        : 0;
    const registration = await navigator.serviceWorker.getRegistration();
    return {
      activeNew: Boolean(await meta.match(`/__rkk/content-s${schema + 1}`)),
      activeOld: Boolean(await meta.match(`/__rkk/content-s${schema}`)),
      old: await count(`rkk-content-s${schema}`),
      apps: (await caches.keys()).filter(name => name.startsWith('rkk-app-'))
        .length,
      busy: Boolean(registration.installing),
    };
  }, SCHEMA);
const shows = (page, what) =>
  until(async () => (await prayerText(page)).length > 300, { what });

test('schema bump: interrupted install keeps the old app whole; completed one is complete at once', async () => {
  const app = deployment(4111);
  try {
    await app.deploy(process.env.E2E_BUILD_DIR);
    const { context, page, seen } = await app.launch();
    await page.goto('/');
    await waitReady(page);
    await page.evaluate(() => localStorage.setItem('fontSize', '22'));
    const openTab = await context.newPage();
    await openTab.goto('/wtorek-1-jutrznia');
    await shows(openTab, 'the tab of the first release');
    await openTab.evaluate(() => (window.__same = true));
    const { apps: appCaches, old: bundles } = await state(page);

    await app.deploy(process.env.E2E_BUILD_DIR_SCHEMA);
    let blocked = 0;
    const block = route => {
      blocked += 1;
      return route.abort('internetdisconnected');
    };
    await context.route(/\/content\/(?!manifest)/, block);
    await page.goto('/');
    await until(() => blocked > 0, {
      what: 'the new worker to ask for content',
      timeout: 60_000,
    });
    await until(async () => !(await state(page)).busy, {
      what: 'the failed install to end',
      timeout: 60_000,
    });
    const failed = await state(page);
    assert.equal(
      failed.activeNew,
      false,
      'an incomplete new set became active',
    );
    assert.ok(
      failed.activeOld && failed.old >= bundles,
      `old set damaged: ${JSON.stringify(failed)}`,
    );
    await context.setOffline(true);
    await page.goto('/benedykt-jutrznia');
    await shows(page, 'the old app, offline, after the failed install');
    await context.setOffline(false);

    await context.unroute(/\/content\/(?!manifest)/, block);
    await page.goto('/');
    await until(async () => (await state(page)).activeNew, {
      what: 'the new set',
      timeout: 90_000,
    });
    // From the moment the new set is active nothing may be missing.
    await context.setOffline(true);
    const next = await context.newPage();
    await next.goto('/droga-krzyzowa');
    await shows(next, 'a never-opened prayer right after the switch');
    await next.goto('/czytania/epifania-w-kanie');
    await shows(next, 'a never-opened reading right after the switch');
    await next.goto('/');
    await until(async () => (await mainText(next)).includes('Tydzień'), {
      what: 'home',
    });
    await waitReady(next, { schema: SCHEMA + 1 });

    assert.equal(
      await openTab.evaluate(() => window.__same),
      true,
      'the old tab was reloaded',
    );
    await push(openTab, '/sroda-1-nieszpory');
    await shows(openTab, 'the old tab, navigating offline after the switch');
    assert.equal(
      await next.evaluate(() => localStorage.getItem('fontSize')),
      '22',
    );
    assert.ok((await state(next)).apps >= appCaches);
    assert.deepEqual(
      seen.errors.filter(
        e => !/Failed to load resource|ServiceWorker|service worker/i.test(e),
      ),
      [],
    );
  } finally {
    await app.dispose();
  }
});
