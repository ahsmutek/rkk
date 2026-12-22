// No hydration or console errors on any route, at clocks far from the build.
const { test, before, after } = require('node:test');
const assert = require('assert/strict');
const { chromium, open, until, mainText, sleep } = require('../lib/browser');

const ROUTES = [
  '/',
  '/inne',
  '/czytania',
  '/kalendarz',
  '/ustawienia',
  '/wtorek-1-jutrznia',
  '/wtorek-1-w-ciagu-dnia',
  '/niedziela-1-wigilia',
  '/lucenarium-1',
  '/benedykt-jutrznia',
  '/droga-swiatla',
  '/czytania/epifania-w-kanie',
  '/poniedzialek-2-w-ciagu-dnia',
  '/_offline',
  '/nie-ma-takiej-strony',
];
const CLOCKS = [
  '2024-11-05T10:00:00',
  '2026-02-18T10:00:00',
  '2026-04-03T10:00:00',
  '2026-12-19T15:01:00',
  '2030-06-05T10:00:00',
];
let browser;
before(async () => (browser = await chromium.launch()));
after(() => browser.close());

for (const clock of CLOCKS) {
  test(`all routes at ${clock}, with and without ?date`, async () => {
    const { context, page, seen } = await open({ browser, at: clock });
    for (const route of ROUTES) {
      for (const query of ['', '?date=2026-04-05']) {
        await page.goto(route + query);
        await page.waitForLoadState('load');
        await until(
          async () => (await mainText(page).catch(() => '')).length > 40,
          { what: route + query },
        );
        await sleep(150);
      }
    }
    assert.deepEqual(seen.errors, []);
    assert.deepEqual(seen.forbidden, []);
    await context.close();
  });
}
