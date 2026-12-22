// Scenario A (first installation) and F (returning user), with the request counts.
const { test } = require('node:test');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { BASE, SOURCE, SCHEMA } = require('../lib/env');
const {
  chromium,
  open,
  waitReady,
  until,
  writeResult,
} = require('../lib/browser');
const { loadMetrics, layoutShift } = require('../lib/metrics');

test('A: renders before the prayer book is downloaded, then stores all of it', async () => {
  const browser = await chromium.launch();
  try {
    const { context, page, seen } = await open({
      browser,
      serviceWorkers: 'allow',
    });
    let release;
    const held = new Promise(resolve => (release = resolve));
    await context.route(/\/content\/(?!manifest)/, async route => {
      await held;
      await route.fallback();
    });
    await page.goto('/');
    await until(async () => (await page.locator('main a').count()) > 20, {
      what: 'the list, with downloads held back',
    });
    release();
    await waitReady(page);
    const stored = await page.evaluate(async schema => {
      const slugs = [];
      for (const request of await (
        await caches.open(`rkk-content-s${schema}`)
      ).keys()) {
        const bundle = await (await caches.match(request)).json();
        slugs.push(...Object.keys(bundle.entries));
      }
      return {
        slugs,
        scope: (await navigator.serviceWorker.getRegistration()).scope,
      };
    }, SCHEMA);
    assert.equal(stored.scope, `${BASE}/`);
    const source = path.join(SOURCE, 'src/data');
    const files = fs
      .readdirSync(source, { recursive: true })
      .filter(name => /\.mdx?$/.test(name));
    assert.equal(stored.slugs.length, files.length, 'every document is stored');
    assert.deepEqual(seen.forbidden, []);
    assert.deepEqual(seen.errors, []);
  } finally {
    await browser.close();
  }
});

test('F: a returning visit downloads no content, data requests or prefetched prayers', async () => {
  const { first, returning, seen } = await loadMetrics(BASE, waitReady);
  writeResult('network-after', { first, returning });
  assert.equal(returning.contentBundles, 0);
  for (const log of seen) {
    assert.deepEqual(log.forbidden, []);
    assert.deepEqual(log.errors, []);
  }
  const again = seen[1].requests.filter(r =>
    /\/content\/(?!manifest)|\/api\//.test(r.url),
  );
  assert.deepEqual(again, []);
});

test('F: hovering and seeing links prefetches no prayer; navigation is served locally', async () => {
  const browser = await chromium.launch();
  try {
    const { context, page, seen } = await open({ browser });
    await page.goto('/');
    await waitReady(page);
    const network = [];
    context.on('response', response => {
      if (!response.fromServiceWorker() && !response.url().endsWith('/sw.js'))
        network.push(response.url());
    });
    const before = seen.requests.length;
    for (const link of (await page.locator('main a').all()).slice(0, 8))
      await link.hover();
    await page.waitForTimeout(500);
    const hovered = seen.requests.slice(before).map(r => r.url);
    assert.deepEqual(
      hovered.filter(url => /\/content\/|\/_next\/data\//.test(url)),
      [],
      'hover must not fetch prayers',
    );
    for (const name of ['jutrznia', 'nieszpory', 'kompleta']) {
      await page.getByRole('link', { name, exact: true }).first().click();
      await until(
        () =>
          page
            .locator(
              'main .whitespace-pre-line h1, main .whitespace-pre-line h2',
            )
            .count(),
        { what: name },
      );
      await page.getByRole('button', { name: 'wróć do listy' }).first().click();
      await until(async () => (await page.locator('main a').count()) > 20, {
        what: 'the list',
      });
    }
    assert.deepEqual(
      network.filter(url => !url.includes('/content/manifest.json')),
      [],
    );
  } finally {
    await browser.close();
  }
});

test('the date-dependent parts arrive without moving the page', async () => {
  const browser = await chromium.launch();
  try {
    for (const url of ['/', '/wtorek-1-jutrznia']) {
      const shift = await layoutShift(browser, BASE, url);
      assert.ok(shift <= 0.05, `${url}: cumulative layout shift ${shift}`);
    }
  } finally {
    await browser.close();
  }
});
