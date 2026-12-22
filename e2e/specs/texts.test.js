// Every public URL, online and offline, shows the text of its source file.
// Scenario B: complete offline use.
const { test, before, after } = require('node:test');
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { BASE, NOW } = require('../lib/env');
const data = require('../lib/data');
const {
  chromium,
  open,
  waitReady,
  until,
  mainText,
  prayerText,
  push,
  realErrors,
  unexpectedFailures,
  PRAYER,
} = require('../lib/browser');
const {
  plan,
  sweep,
  fromSources,
  expectDocument,
  prayerUrl,
  readingUrl,
} = require('../lib/sweep');

let browser;
before(async () => (browser = await chromium.launch()));
after(() => browser.close());

test('online: every text in every season it exists, without errors', async () => {
  const { context, page, seen } = await open({
    browser,
    at: NOW,
    serviceWorkers: 'block',
  });
  await page.goto('/');
  await until(() => page.locator('main a').count(), { what: 'home' });
  const groups = await plan(BASE);
  const { visited, failures } = await sweep(page, groups, fromSources);
  assert.deepEqual(failures, []);
  assert.equal(
    visited,
    groups.reduce((sum, group) => sum + group.items.length, 0),
  );
  assert.deepEqual(seen.errors, []);
  assert.deepEqual(seen.forbidden, []);
  await context.close();
});

test('offline: every text without having been visited, deep links, reload, reopening', async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rkk-offline-'));
  let { context, page, seen } = await open({ profile, at: NOW });
  try {
    await page.goto('/');
    await waitReady(page);
    await context.setOffline(true);
    await page.reload();
    await until(async () => (await page.locator('main a').count()) > 20, {
      what: 'home after reload',
    });
    const { failures } = await sweep(page, await plan(BASE), fromSources);
    assert.deepEqual(failures, []);
    assert.deepEqual(realErrors(seen), []);

    // Cold loads: each one is a new document.
    const cold = [
      prayerUrl('wtorek-1-jutrznia'),
      prayerUrl('benedykt-jutrznia'),
      prayerUrl('lucenarium-1'),
      prayerUrl('droga-krzyzowa'),
      prayerUrl('niedziela-1-wigilia'),
      prayerUrl('poniedziałek-2-w-ciagu-dnia'),
      prayerUrl('poniedzialek-2-w-ciagu-dnia'),
      '/poniedziałek-2-w-ciagu-dnia',
      '/wtorek-2-kompleta?date=2026-04-21',
      '/benedykt-jutrznia?date=2026-02-18',
      readingUrl('epifania-w-kanie'),
      readingUrl('sroda-popielcowa'),
      readingUrl([...data.readings.keys()].at(-1)),
      readingUrl('1-niedziela-adwentu-rok-b'),
    ];
    for (const url of cold) {
      const tab = await context.newPage();
      await tab.goto(url);
      await until(
        () =>
          tab
            .locator(
              `${PRAYER} h1, ${PRAYER} h2, ${PRAYER} p:not([role=status])`,
            )
            .count(),
        { what: url },
      );
      const text = await prayerText(tab);
      assert.ok(
        text.length > 100 && !/Jesteś offline/.test(text),
        `${url}: ${text.slice(0, 80)}`,
      );
      assert.equal(
        new URL(tab.url()).pathname,
        new URL(url, BASE).pathname,
        'URL kept',
      );
      await tab.reload();
      await until(async () => (await prayerText(tab)) === text, {
        what: `${url} after refresh`,
      });
      await tab.close();
    }
    for (const url of [
      '/',
      '/inne',
      '/czytania',
      '/kalendarz',
      '/ustawienia',
      '/?date=2026-04-03',
      '/kalendarz?date=2026-02-18',
    ]) {
      const tab = await context.newPage();
      await tab.goto(url);
      await until(async () => (await mainText(tab)).length > 100, {
        what: url,
      });
      assert.doesNotMatch(await mainText(tab), /Jesteś offline/, url);
      await tab.close();
    }

    // Calendar, date selection and history.
    await push(page, '/kalendarz');
    await until(() => page.locator('.react-calendar').count(), {
      what: 'calendar',
    });
    await page
      .locator('.react-calendar__month-view__days button', { hasText: /^24$/ })
      .first()
      .click();
    await until(async () => /24 grudnia 2026/.test(await mainText(page)), {
      what: 'picked day',
    });
    await page.goBack();
    await page.goForward();
    await until(() => page.locator('.react-calendar').count(), {
      what: 'calendar again',
    });

    await context.close();
    ({ context, page, seen } = await open({ profile }));
    await context.setOffline(true);
    await page.goto(prayerUrl('wtorek-1-jutrznia'));
    await expectDocument(
      page,
      data.prayerFile('wtorek-1-jutrznia', 'advent'),
      'after closing and reopening offline',
    );
    assert.deepEqual(realErrors(seen), []);
    assert.deepEqual(unexpectedFailures(seen), []);
  } finally {
    await context.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
});
