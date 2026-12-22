// ?date across client navigation, history, slow page loads and page restores.
const { test, before, after } = require('node:test');
const assert = require('assert/strict');
const {
  chromium,
  open,
  until,
  mainText,
  prayerText,
  push,
  pageShow,
  setVisibility,
  sleep,
} = require('../lib/browser');
const { recordFrames, frames } = require('../lib/frames');

const NOW = '2026-12-22T10:00:00';
const APRIL_5 = '5 kwietnia 2026';
const APRIL_3 = '3 kwietnia 2026';
const DATE =
  /\d{1,2} (stycznia|lutego|marca|kwietnia|maja|czerwca|lipca|sierpnia|września|października|listopada|grudnia) \d{4}/g;
const dates = text => [...new Set(text.match(DATE) || [])];

let browser;
before(async () => (browser = await chromium.launch()));
after(() => browser.close());

async function start(url) {
  const session = await open({ browser, at: NOW, serviceWorkers: 'block' });
  await recordFrames(session.page);
  await session.page.goto(url);
  return session;
}
const shows = (page, date) =>
  until(async () => (await mainText(page)).includes(date), { what: date });
const forget = page => page.evaluate(() => (window.__frames = []));

test('the first render of the next page already has the new date', async () => {
  const { context, page } = await start('/?date=2026-04-05');
  await shows(page, APRIL_5);
  await push(page, '/inne?date=2026-04-03');
  await shows(page, APRIL_3);
  await forget(page);
  await push(page, '/czytania?date=2026-04-05');
  await shows(page, APRIL_5);
  const seen = (await frames(page))
    .filter(f => /czytani|Czytani/.test(f.main))
    .flatMap(f => dates(f.main));
  assert.ok(
    !seen.includes(APRIL_3),
    'the new page was first rendered with the old date',
  );
  await context.close();
});

test('links keep ?date; back and forward restore each date', async () => {
  const { context, page } = await start('/?date=2026-04-05');
  await shows(page, APRIL_5);
  await page.locator('main a', { hasText: 'jutrznia' }).first().click();
  await until(
    () =>
      new URL(page.url()).search === '?date=2026-04-05' &&
      new URL(page.url()).pathname !== '/',
    { what: 'prayer url' },
  );
  await page.getByRole('button', { name: 'wróć do listy' }).first().click();
  await shows(page, APRIL_5);
  await push(page, '/?date=2026-04-03');
  await shows(page, APRIL_3);
  await page.goBack();
  await shows(page, APRIL_5);
  await page.goForward();
  await shows(page, APRIL_3);
  await push(page, '/');
  await shows(page, '22 grudnia 2026');
  await context.close();
});

test('while a slow back navigation loads, the old page keeps its own date', async () => {
  const { context, page } = await start('/kalendarz?date=2026-04-05');
  await shows(page, APRIL_5);
  await push(page, '/?date=2026-04-03');
  await shows(page, APRIL_3);
  await page.reload();
  await shows(page, APRIL_3);
  let release;
  const held = new Promise(resolve => (release = resolve));
  await context.route('**/_next/static/**', async route => {
    await held;
    await route.fallback();
  });
  await forget(page);
  await page.evaluate(() => history.back());
  await until(() => page.url().includes('kalendarz'), {
    what: 'the URL to change',
  });
  // Anything that makes the old page render again while it is still mounted.
  await setVisibility(page, 'visible');
  await sleep(300);
  assert.deepEqual(dates(await mainText(page)), [APRIL_3]);
  release();
  await until(() => page.locator('.react-calendar').count(), {
    what: 'the calendar',
  });
  await shows(page, APRIL_5);
  const shown = [...new Set((await frames(page)).flatMap(f => dates(f.main)))];
  assert.deepEqual(
    shown.filter(date => date !== APRIL_3 && date !== APRIL_5),
    [],
    'a third date flashed',
  );
  await context.close();
});

test('direct load, restore from the back-forward cache and pageshow keep the date', async () => {
  const { context, page } = await start('/wtorek-1-nieszpory?date=2026-04-21');
  await until(async () => (await prayerText(page)).length > 300, {
    what: 'the prayer',
  });
  const text = await prayerText(page);
  await pageShow(page);
  await page.goto('/manifest.json');
  await page.goBack();
  await until(async () => (await prayerText(page)) === text, {
    what: 'the same prayer after returning',
  });
  assert.equal(new URL(page.url()).search, '?date=2026-04-21');
  await context.close();
});
