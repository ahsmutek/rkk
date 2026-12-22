// Scenario E: later deployments of the new application.
const { test } = require('node:test');
const assert = require('assert/strict');
const { MARKER, NEW_LABEL } = require('../lib/build');
const { SCHEMA } = require('../lib/env');
const { until, waitReady, mainText, prayerText } = require('../lib/browser');
const { deployment } = require('../lib/swap');

const CUSTOM = '**/content/custom.*.json';
const PRAYER = '/benedykt-jutrznia';
const bundlesIn = requests =>
  requests
    .map(r => new URL(r.url).pathname)
    .filter(p => /^\/content\/(?!manifest)/.test(p));
const activeVersion = page =>
  page.evaluate(
    async schema =>
      (
        await (
          await (
            await caches.open('rkk-meta')
          ).match(`/__rkk/content-s${schema}`)
        ).json()
      ).version,
    SCHEMA,
  );
const hasMarker = async page => (await prayerText(page)).includes(MARKER);
const shows = page =>
  until(async () => (await prayerText(page)).length > 300, {
    what: 'the prayer',
  });

test('code-only and one-prayer updates, with failures in between', async () => {
  const app = deployment(4110);
  try {
    await app.deploy(process.env.E2E_BUILD_DIR);
    let { context, page, seen } = await app.launch();
    await page.goto('/');
    await waitReady(page);
    await page.evaluate(() => localStorage.setItem('fontSize', '22'));
    const v1 = await activeVersion(page);

    // Code only: nothing of the content is downloaded again, open pages stay.
    await page.goto(PRAYER);
    await shows(page);
    await page.evaluate(() => (window.__same = true));
    await app.deploy(process.env.E2E_BUILD_DIR_CODE);
    let from = seen.requests.length;
    const second = await context.newPage();
    await second.goto('/');
    await until(
      async () => {
        await second.goto(PRAYER);
        await shows(second);
        return (await mainText(second)).includes(NEW_LABEL);
      },
      { what: 'the new code in a new load', timeout: 60_000 },
    );
    assert.equal(
      await page.evaluate(() => window.__same),
      true,
      'the open tab was reloaded',
    );
    assert.deepEqual(
      bundlesIn(seen.requests.slice(from)),
      [],
      'a code-only change downloaded content',
    );
    ({ context, page, seen } = await app.launch());
    await page.goto(PRAYER);
    await until(async () => (await mainText(page)).includes(NEW_LABEL), {
      what: 'the new code',
    });
    assert.equal(await activeVersion(page), v1);

    // One changed prayer, first failing in three ways.
    const tab = await context.newPage();
    await tab.goto(PRAYER);
    await shows(tab);
    await tab.evaluate(() => (window.__same = true));
    await app.deploy(process.env.E2E_BUILD_DIR_CONTENT);
    const faults = {
      interrupted: route => route.abort('internetdisconnected'),
      corrupted: route =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: '{"schema":1,"name":"custom","entries":{}}',
        }),
      'HTML in place of JSON': route =>
        route.fulfill({
          status: 200,
          contentType: 'text/html',
          body: '<!DOCTYPE html><p>portal</p>',
        }),
      'quota exceeded': null,
    };
    // Between the faults the new text stays unreachable: going online again
    // starts an update at once, which must not slip in before the next fault.
    const block = route => route.abort('internetdisconnected');
    await context.route(CUSTOM, block);
    for (const [name, fault] of Object.entries(faults)) {
      let cdp;
      if (fault) await context.route(CUSTOM, fault);
      else {
        cdp = await context.newCDPSession(page);
        await cdp.send('Storage.overrideQuotaForOrigin', {
          origin: app.base,
          quotaSize: 1024,
        });
        await context.unroute(CUSTOM, block); // the download succeeds, storing it not
      }
      from = seen.requests.length;
      await page.goto('/');
      await until(
        () =>
          seen.requests
            .slice(from)
            .some(r => r.url.includes('/content/manifest.json')),
        { what: `${name}: the update check` },
      );
      await page.waitForTimeout(2000);
      assert.equal(
        await activeVersion(page),
        v1,
        `${name}: the old set stays active`,
      );
      await context.setOffline(true);
      await page.goto(PRAYER);
      await shows(page);
      assert.equal(await hasMarker(page), false, `${name}: old text offline`);
      if (!fault) await context.route(CUSTOM, block);
      await context.setOffline(false);
      if (fault) await context.unroute(CUSTOM, fault);
      else
        await cdp.send('Storage.overrideQuotaForOrigin', { origin: app.base });
    }

    // The update succeeds, with two tabs open.
    from = seen.requests.length;
    await context.unroute(CUSTOM, block);
    await page.goto('/');
    await until(async () => (await activeVersion(page)) !== v1, {
      what: 'the new content set',
      timeout: 60_000,
    });
    const fetched = bundlesIn(seen.requests.slice(from));
    assert.equal(fetched.length, 1, `downloaded ${fetched}`);
    assert.match(fetched[0], /\/content\/custom\./);
    assert.equal(
      await tab.evaluate(() => window.__same),
      true,
      'the second tab was reloaded',
    );
    assert.equal(
      await hasMarker(tab),
      false,
      'the text under an open prayer was swapped',
    );

    await context.setOffline(true);
    await page.goto(PRAYER);
    await until(() => hasMarker(page), { what: 'the new text, offline' });
    assert.equal(
      await page.evaluate(() => localStorage.getItem('fontSize')),
      '22',
    );
    for (const url of [
      '/',
      '/wtorek-1-jutrznia',
      '/czytania/epifania-w-kanie',
      '/kalendarz?date=2026-02-18',
      '/sroda-1-nieszpory?date=2026-04-05',
    ]) {
      await page.goto(url);
      await until(async () => (await mainText(page)).length > 300, {
        what: `${url} offline`,
      });
    }
  } finally {
    await app.dispose();
  }
});
