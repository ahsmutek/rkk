// Scenarios C and D: an open prayer crosses time boundaries, online, offline,
// after being in the background and after sleep.
const { test, describe, before, after } = require('node:test');
const assert = require('assert/strict');
const { BASE } = require('../lib/env');
const data = require('../lib/data');
const {
  chromium,
  open,
  waitReady,
  until,
  prayerText,
  mainText,
  setVisibility,
  pageShow,
  sleep,
  PRAYER,
} = require('../lib/browser');
const { MISSING } = require('../lib/sweep');
const { expectDocument } = require('../lib/sweep');
const { read } = require('../lib/text');

const DAY = 86_400_000;
const pad = n => String(n).padStart(2, '0');
const iso = date =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const at = local => new Date(local).getTime();

/** The season whose text is due at an instant (no ?date). */
async function seasonAt(ms) {
  const date = new Date(ms);
  if (date.getDay() === 6 && date.getHours() >= 15)
    date.setDate(date.getDate() + 1);
  return (
    (await data.calendar(BASE)).find(day => day.date === iso(date))?.season ??
    'ordinary'
  );
}

/** A WeeklyRotation switch of 2026 that falls in ordinary time, in the given month range. */
async function rotationSwitch(fromMonth, toMonth) {
  for (let k = 1; k < 27; k += 1) {
    const ms = at('2026-01-01T00:00:00') + (k * 14 + 1) * DAY;
    const month = new Date(ms).getMonth() + 1;
    if (
      month >= fromMonth &&
      month <= toMonth &&
      (await seasonAt(ms)) === 'ordinary'
    )
      return ms;
  }
  throw new Error('no rotation switch found');
}

async function beforeAdvent() {
  const first = (await data.calendar(BASE)).find(
    day => day.season === 'advent' && day.date > '2026-11-01',
  );
  const date = new Date(`${first.date}T15:00:00`);
  while (date.getDay() !== 6) date.setDate(date.getDate() - 1);
  return date.getTime();
}

const BOUNDARIES = [
  ['Saturday 15:00 into Advent', 'sobota-1-jutrznia', beforeAdvent],
  [
    'midnight into Christmas',
    'niedziela-1-jutrznia',
    () => at('2026-12-25T00:00:00'),
  ],
  ['midnight into Lent', 'sroda-1-jutrznia', () => at('2026-02-18T00:00:00')],
  [
    'rotation at 01:00 in summer time',
    'wtorek-1-w-ciagu-dnia',
    () => rotationSwitch(6, 9),
  ],
  [
    'rotation at midnight in winter',
    'wtorek-1-w-ciagu-dnia',
    () => rotationSwitch(1, 2),
  ],
  ['ordinary midnight', 'czwartek-1-jutrznia', () => at('2026-07-09T00:00:00')],
];

const WAYS = {
  'in front': async page => page.clock.fastForward(1000),
  offline: async page => page.clock.fastForward(1000),
  'after the background': async (page, boundary) => {
    await setVisibility(page, 'hidden');
    await page.clock.setSystemTime(boundary + 20 * 60_000);
    await setVisibility(page, 'visible');
  },
  'after sleep': async (page, boundary) => {
    await page.clock.setSystemTime(boundary + 40 * 60_000);
    await pageShow(page);
  },
};

/** What a page freshly opened at that instant shows. */
async function freshText(url, ms) {
  const { context, page } = await open({
    browser,
    at: ms,
    serviceWorkers: 'block',
  });
  await page.goto(url);
  const text = await until(
    async () => {
      const now = await prayerText(page);
      return now.includes(MISSING) || now.length > 300 ? now : null;
    },
    { what: `a fresh ${url}` },
  );
  await context.close();
  return text;
}

/**
 * The two states around a boundary: the source file each must show, and the
 * whole text as a fresh load shows it (which also covers rotating parts).
 */
async function around(slug, boundary) {
  const state = async ms => ({
    file: data.prayerFile(slug, await seasonAt(ms)),
    text: await freshText(`/${slug}`, ms),
  });
  const [was, is] = [
    await state(boundary - 1000),
    await state(boundary + 45 * 60_000),
  ];
  if (was.file && is.file && read(was.file) !== read(is.file)) {
    assert.notEqual(
      was.text,
      is.text,
      `${slug}: two different sources read the same`,
    );
  }
  return { was, is };
}

async function check(page, { file, text }, label) {
  await until(async () => (await prayerText(page)) === text, {
    what: `${label}: the text of a fresh load`,
  });
  if (file) await expectDocument(page, file, label);
}

/** Opens a prayer one second before `boundary` with the clock stopped. */
async function openBefore(browser, url, boundary, offline) {
  const session = await open({ browser, at: boundary - 5 * 60_000 });
  const { context, page } = session;
  await page.goto(url);
  await waitReady(page);
  await until(async () => (await prayerText(page)).length > 50, {
    what: 'the prayer',
  });
  if (offline) await context.setOffline(true);
  await page.clock.pauseAt(boundary - 1000);
  await page.evaluate(() => (window.__sameDocument = true));
  return session;
}

const facts = page =>
  page.evaluate(() => ({
    url: location.href,
    history: history.length,
    marker: window.__sameDocument === true,
    scroll: scrollY,
  }));

let browser;
before(async () => (browser = await chromium.launch()));
after(() => browser.close());

describe('an open prayer', { concurrency: 3 }, () => {
  for (const [name, slug, instant] of BOUNDARIES) {
    test(name, async () => {
      const boundary = await instant();
      const { was, is } = await around(slug, boundary);
      for (const [way, cross] of Object.entries(WAYS)) {
        const { context, page, seen } = await openBefore(
          browser,
          `/${slug}`,
          boundary,
          way === 'offline',
        );
        const label = `${name}, ${way}`;
        await check(page, was, `${label}, one second before`);
        await page.evaluate(() => window.scrollTo(0, 300));
        const start = await facts(page);
        await cross(page, boundary);
        await check(page, is, `${label}, after`);
        const end = await facts(page);
        assert.deepEqual(
          [end.url, end.history, end.marker],
          [start.url, start.history, true],
          label,
        );
        assert.ok(
          end.scroll > 0,
          `${label}: scroll position lost (${start.scroll} -> ${end.scroll})`,
        );
        assert.deepEqual(seen.errors, [], label);
        await context.close();
      }
    });
  }

  test('several boundaries slept through at once', async () => {
    const boundary = await beforeAdvent();
    const { context, page } = await openBefore(
      browser,
      '/sobota-1-jutrznia',
      boundary,
      true,
    );
    const later = at('2026-12-26T12:00:00');
    const fresh = {
      file: data.prayerFile('sobota-1-jutrznia', await seasonAt(later)),
      text: await freshText('/sobota-1-jutrznia', later),
    };
    await page.clock.setSystemTime(later);
    await setVisibility(page, 'visible');
    await check(page, fresh, 'after four weeks');
    await context.close();
  });

  test('midnight under an unchanged text: rebuilt at most once, same position, then left alone', async () => {
    const boundary = at('2026-12-23T00:00:00');
    const { context, page } = await openBefore(
      browser,
      '/droga-krzyzowa',
      boundary,
      false,
    );
    const heading = `${PRAYER} h1, ${PRAYER} h2`;
    const mark = () =>
      page.evaluate(
        selector => (document.querySelector(selector).__original = true),
        heading,
      );
    const isSame = () =>
      page.evaluate(
        selector => document.querySelector(selector).__original === true,
        heading,
      );
    await page.evaluate(() => window.scrollTo(0, 600));
    await mark();
    // Within one day nothing is rebuilt, whatever the timers do.
    await setVisibility(page, 'hidden');
    await setVisibility(page, 'visible');
    assert.ok(await isSame(), 'rebuilt although nothing changed');
    const text = await prayerText(page);
    const scroll = (await facts(page)).scroll;
    assert.ok(scroll > 0);
    await page.clock.fastForward(1000);
    await sleep(300);
    assert.equal(await prayerText(page), text);
    assert.equal(
      (await facts(page)).scroll,
      scroll,
      'position lost at midnight',
    );
    await mark();
    await page.clock.runFor(3 * 60_000);
    await pageShow(page);
    await sleep(300);
    assert.ok(await isSame(), 'rebuilt more than once');
    await context.close();
  });

  test('a season change while the new text is slow: the old one stays, invisible', async () => {
    const boundary = at('2026-12-25T00:00:00');
    const { context, page, seen } = await open({
      browser,
      at: boundary - 60_000,
      serviceWorkers: 'block',
    });
    let release;
    const held = new Promise(resolve => (release = resolve));
    await context.route('**/content/christmas.*.json', async route => {
      await held;
      await route.fallback();
    });
    await page.goto('/niedziela-1-jutrznia');
    await until(async () => (await prayerText(page)).length > 300, {
      what: 'the advent text',
    });
    await page.clock.pauseAt(boundary - 1000);
    await page.evaluate(() => window.scrollTo(0, 600));
    const before = await prayerText(page);
    await page.clock.fastForward(1000);
    const box = page.locator(PRAYER).first();
    await until(
      async () => (await box.getAttribute('class')).includes('invisible'),
      { what: 'the outdated text to be hidden' },
    );
    const state = await page.evaluate(selector => {
      const root = document.querySelector(selector);
      const visible = [root, ...root.querySelectorAll('*')].filter(
        element =>
          element.textContent.trim() &&
          getComputedStyle(element).visibility !== 'hidden' &&
          element.getClientRects().length,
      );
      return {
        visible: visible.map(element => element.textContent.slice(0, 40)),
        length: root.textContent.length,
        scroll: scrollY,
      };
    }, PRAYER);
    assert.deepEqual(state.visible, [], 'part of the outdated text is visible');
    assert.ok(state.length > 300, 'the outdated text left the DOM');
    assert.equal(state.scroll, 600);
    assert.equal(await page.title(), 'Liturgia Godzin');
    release();
    await expectDocument(
      page,
      data.prayerFile('niedziela-1-jutrznia', 'christmas'),
      'christmas after the delay',
    );
    assert.notEqual(await prayerText(page), before);
    assert.ok((await facts(page)).scroll > 0, 'position lost');
    assert.deepEqual(seen.errors, []);
    await context.close();
  });

  test('?date keeps its day across midnight and Saturday 15:00', async () => {
    const boundary = await beforeAdvent();
    const date = iso(new Date(boundary));
    const { context, page } = await openBefore(
      browser,
      `/sobota-1-jutrznia?date=${date}`,
      boundary,
      false,
    );
    const text = await prayerText(page);
    await page.clock.fastForward(1000);
    await page.clock.setSystemTime(boundary + 2 * DAY);
    await setVisibility(page, 'visible');
    await page.clock.runFor(2000);
    assert.equal(await prayerText(page), text);
    await context.close();
  });

  test('a clock set back is followed without any event', async () => {
    const boundary = at('2026-12-25T00:00:00');
    const { context, page } = await openBefore(
      browser,
      '/niedziela-1-jutrznia',
      boundary,
      false,
    );
    const advent = await prayerText(page);
    await page.clock.fastForward(1000);
    await until(async () => (await prayerText(page)) !== advent, {
      what: 'christmas',
    });
    await page.clock.setSystemTime(boundary - DAY);
    await page.clock.runFor(61_000);
    await until(async () => (await prayerText(page)) === advent, {
      what: 'advent again',
    });
    await context.close();
  });
});

test('home: at Saturday 15:00 the list and dot move, the header keeps Saturday', async () => {
  const boundary = at('2026-12-19T15:00:00');
  const { context, page } = await open({
    browser,
    at: boundary - 60_000,
    serviceWorkers: 'block',
  });
  await page.goto('/');
  await until(() => page.locator('main a').count(), { what: 'home' });
  await page.clock.pauseAt(boundary - 1000);
  const dot = () =>
    page
      .locator('main .bg-green-400')
      .evaluateAll(list => list.map(e => e.parentElement.innerText.trim()));
  assert.deepEqual(await dot(), ['Sobota']);
  await page.clock.fastForward(1000);
  await until(async () => (await dot()).join() === 'Niedziela', {
    what: 'the dot on Sunday',
  });
  assert.match(await mainText(page), /Sobota, 19 grudnia 2026/);
  await context.close();
});

test('a device in another timezone follows its own clock', async () => {
  // Saturday 22:00 in New York.
  const { context, page } = await open({
    browser,
    timezoneId: 'America/New_York',
    at: '2026-12-20T03:00:00Z',
    serviceWorkers: 'block',
  });
  await page.goto('/');
  await until(() => page.locator('main a').count(), { what: 'home' });
  assert.match(await mainText(page), /Sobota, 19 grudnia 2026/);
  await context.close();
});
