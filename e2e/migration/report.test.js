// Spec section 18: before and after, measured; request counts and layout shift.
const { test } = require('node:test');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const {
  chromium,
  open,
  waitReady,
  writeResult,
  sleep,
} = require('../lib/browser');
const { loadMetrics, layoutShift } = require('../lib/metrics');
const report = require('./lib/report');
const baseline = require('./lib/baseline');
const { startServer } = require('../lib/server');

const URLS = ['/', '/wtorek-1-jutrznia'];
const NOW = '2026-12-22T10:00:00';

/** Prayer data fetched just by looking at the home page. */
async function prefetched(browser, base) {
  const { context, page, seen } = await open({ browser, base, at: NOW });
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  for (let y = 0; y < 6000; y += 400) {
    await page.evaluate(to => window.scrollTo(0, to), y);
    await sleep(100);
  }
  await page.waitForLoadState('networkidle');
  await sleep(1000);
  const found = seen.requests.filter(r =>
    /\/_next\/data\/[^/]+\/(?!index|inne|czytania\.json|kalendarz|ustawienia)/.test(
      r.url,
    ),
  );
  await context.close();
  return new Set(found.map(r => r.url)).size;
}

/** The yes/no rows of the table, each tried in the browser. */
async function behaviour(browser, base, ready) {
  const result = {};
  {
    const { context, page } = await open({ browser, base });
    await page.goto('/');
    await ready(page);
    await context.setOffline(true);
    for (const [key, url] of [
      ['neverVisitedPrayerOffline', '/sroda-2-nieszpory'],
      ['neverVisitedReadingOffline', '/czytania/epifania-w-kanie'],
    ]) {
      await page.goto(url);
      await page.waitForLoadState('load');
      await sleep(1000);
      const text = await page.locator('main').innerText();
      result[key] = text.length > 600 && !/Jesteś offline/.test(text);
    }
    await context.close();
  }
  for (const [key, url, from] of [
    ['homeFollowsSaturday15', '/', '2026-12-19T14:59:00'],
    ['openPrayerFollowsSeason', '/niedziela-1-jutrznia', '2026-12-24T23:59:00'],
  ]) {
    const { context, page } = await open({
      browser,
      base,
      at: from,
      serviceWorkers: 'block',
    });
    await page.goto(url);
    await page.waitForLoadState('networkidle');
    const look = () =>
      page.evaluate(() =>
        [
          document.querySelector('main').innerText,
          [...document.querySelectorAll('main .bg-green-400')]
            .map(e => e.parentElement.innerText)
            .join(),
        ].join(),
      );
    const before = await look();
    await page.clock.fastForward(3 * 60_000);
    await sleep(1500);
    result[key] = (await look()) !== before;
    await context.close();
  }
  return result;
}

async function measure(browser, directory, port, ready) {
  const server = await startServer(directory, port);
  const base = `http://localhost:${port}`;
  try {
    const load = await loadMetrics(base, ready);
    const result = {
      ...report.build(directory),
      home: await report.page(base, '/'),
      customListing: await report.page(base, '/inne'),
      readingsListing: await report.page(base, '/czytania'),
      prefetchedPrayerPages: await prefetched(browser, base),
      behaviour: await behaviour(browser, base, ready),
      firstLoad: load.first,
      returningVisit: load.returning,
      layoutShift: {},
    };
    for (const url of URLS)
      result.layoutShift[url] = await layoutShift(browser, base, url);
    return result;
  } finally {
    await server.stop();
  }
}

test('section 18 numbers; layout shift no worse than before', async () => {
  const browser = await chromium.launch();
  try {
    const before = await measure(browser, baseline.directory(), 4116, page =>
      page.evaluate(() => navigator.serviceWorker.ready),
    );
    const precache = fs.readFileSync(
      path.join(baseline.directory(), 'public/sw.js'),
      'utf8',
    );
    before.offline = {
      complete: false,
      note: 'only the precached shell and pages already visited',
      precacheEntries: (precache.match(/\{url:"/g) || []).length,
      storageAfterFirstLoad: before.firstLoad.storage,
    };
    const after = await measure(
      browser,
      process.env.E2E_BUILD_DIR,
      4117,
      waitReady,
    );
    after.offline = {
      complete: 'all 521 documents: specs/texts.test.js',
      ...report.offlineContent(process.env.E2E_BUILD_DIR),
      storageAfterFirstLoad: after.firstLoad.storage,
    };
    writeResult('section18', {
      measuredOn: 'local next start, Chromium, uncompressed unless stated',
      before,
      after,
    });
    assert.equal(after.isrRoutesTotal, 0);
    assert.equal(after.prefetchedPrayerPages, 0);
    assert.deepEqual(Object.values(after.behaviour), [true, true, true, true]);
    assert.equal(after.returningVisit.contentBundles, 0);
    for (const url of URLS) {
      assert.ok(
        after.layoutShift[url] <= Math.max(before.layoutShift[url], 0.02),
        `${url}: CLS ${before.layoutShift[url]} -> ${after.layoutShift[url]}`,
      );
    }
  } finally {
    await browser.close();
  }
});
