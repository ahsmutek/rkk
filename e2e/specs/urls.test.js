// Public URLs as the server answers them, listing payloads and the readings list.
const { test } = require('node:test');
const assert = require('assert/strict');
const { BASE } = require('../lib/env');
const data = require('../lib/data');
const { chromium, open, until, prayerText } = require('../lib/browser');
const { prayerUrl, readingUrl } = require('../lib/sweep');

const PAGES = [
  '/',
  '/inne',
  '/czytania',
  '/kalendarz',
  '/ustawienia',
  '/api/config',
  '/manifest.json',
  '/sw.js',
];
const get = url => fetch(BASE + url, { redirect: 'manual' });

test('every public URL answers 200 without a redirect, in both spellings', async () => {
  const urls = [
    ...PAGES,
    ...data.prayerSlugs.map(prayerUrl),
    ...[...data.readings.keys()].map(readingUrl),
    '/poniedziałek-2-w-ciagu-dnia',
    '/wtorek-1-jutrznia?date=2026-04-05',
  ];
  const bad = [];
  const queue = [...urls];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      while (queue.length) {
        const url = queue.shift();
        const response = await get(url);
        await response.arrayBuffer();
        if (response.status !== 200) bad.push(`${response.status} ${url}`);
      }
    }),
  );
  assert.deepEqual(bad, []);
});

test('pages carry no prayer text and no framework data', async () => {
  for (const url of ['/', '/inne', '/czytania', '/wtorek-1-jutrznia']) {
    const html = await (await get(url)).text();
    assert.ok(html.length < 40_000, `${url} is ${html.length} bytes`);
    assert.doesNotMatch(
      html,
      /compiledSource|__N_SSG|Tydzień pierwszy|2026/,
      url,
    );
  }
});

test('every reading link opens its reading; an unknown address leads home', async () => {
  const browser = await chromium.launch();
  try {
    const { context, page, seen } = await open({
      browser,
      serviceWorkers: 'block',
    });
    await page.goto('/czytania');
    await until(
      async () => (await page.locator('main a[href*="czytania"]').count()) > 0,
      { what: 'links' },
    );
    const links = await page
      .locator('main a[href*="czytania"]')
      .evaluateAll(list => list.map(a => a.getAttribute('href')));
    const slugs = links.map(href =>
      decodeURIComponent(
        href.replace(/^\/?czytania\//, '').split('?')[0],
      ).normalize('NFC'),
    );
    assert.deepEqual([...slugs].sort(), [...data.readings.keys()].sort());
    await page.locator('main a[href*="czytania"]').first().click();
    await until(async () => (await prayerText(page)).length > 200, {
      what: 'the first reading',
    });
    assert.match(new URL(page.url()).pathname, /^\/czytania\/[^/]+$/);

    await page.goto('/nie-ma-takiej-strony');
    await until(() => new URL(page.url()).pathname === '/', {
      what: 'redirect home',
    });
    await page.goto('/czytania/nie-ma');
    await until(() => new URL(page.url()).pathname === '/', {
      what: 'redirect home',
    });
    assert.deepEqual(seen.errors, []);
    await context.close();
  } finally {
    await browser.close();
  }
});
