// Nothing wrong is ever on screen, not even for one frame.
const { test, before, after } = require('node:test');
const assert = require('assert/strict');
const { BASE } = require('../lib/env');
const data = require('../lib/data');
const {
  chromium,
  open,
  until,
  mainText,
  prayerText,
  sleep,
} = require('../lib/browser');
const { recordFrames, frames } = require('../lib/frames');
const { MISSING } = require('../lib/sweep');

const NOT_TODAY = 'Upsi! Ktoś zapomniał o kalendarzu';
const DATE =
  /\d{1,2} (stycznia|lutego|marca|kwietnia|maja|czerwca|lipca|sierpnia|września|października|listopada|grudnia) \d{4}/g;
let browser;
before(async () => (browser = await chromium.launch()));
after(() => browser.close());

/** Loads with content slowed down, to widen every window for a wrong frame. */
async function load(url, at) {
  const { context, page, seen } = await open({
    browser,
    at,
    serviceWorkers: 'block',
  });
  await context.route('**/content/*.json', async route => {
    await sleep(400);
    await route.fallback();
  });
  await recordFrames(page);
  await page.goto(url);
  return { context, page, seen };
}

test('the HTML from the server contains nothing that depends on the date', async () => {
  for (const url of [
    '/',
    '/inne',
    '/czytania',
    '/kalendarz',
    '/wtorek-1-jutrznia',
  ]) {
    const html = await (await fetch(BASE + url)).text();
    const body = html.slice(html.indexOf('<body'));
    assert.doesNotMatch(body, DATE, url);
    assert.doesNotMatch(body, /Tydzień|bg-green-400|Jesteś offline/, url);
  }
});

for (const [name, url, at, date, day] of [
  [
    'far from the build day',
    '/',
    '2026-02-18T10:00:00',
    '18 lutego 2026',
    'Środa',
  ],
  [
    'on Saturday evening',
    '/',
    '2026-11-28T15:30:00',
    '28 listopada 2026',
    'Niedziela',
  ],
  [
    'with ?date',
    '/?date=2026-04-05',
    '2026-12-22T10:00:00',
    '5 kwietnia 2026',
    null,
  ],
]) {
  test(`home ${name}: only the right date and dot ever appear`, async () => {
    const { context, page } = await load(url, at);
    await until(async () => (await mainText(page)).includes(date), {
      what: date,
    });
    await sleep(500);
    const all = await frames(page);
    assert.deepEqual(
      [...new Set(all.flatMap(f => f.main.match(DATE) || []))],
      [date],
    );
    const dots = [...new Set(all.map(f => f.dot).filter(Boolean))];
    assert.ok(dots.length <= 1, `dot was on ${dots}`);
    if (day) assert.deepEqual(dots, [day]);
    await context.close();
  });
}

for (const [url, at] of [
  ['/sroda-1-jutrznia', '2026-02-18T10:00:00'],
  ['/niedziela-1-jutrznia', '2026-12-25T10:00:00'],
  ['/wtorek-1-nieszpory?date=2026-04-21', '2026-12-22T10:00:00'],
]) {
  test(`${url}: no frame shows another text`, async () => {
    const { context, page } = await load(url, at);
    await until(async () => (await prayerText(page)).length > 300, {
      what: 'the prayer',
    });
    const final = await prayerText(page);
    const wrong = (await frames(page))
      .map(f => f.prayer)
      .filter(t => t && t !== 'wróć do listy' && t !== final);
    assert.equal(
      wrong.length,
      0,
      `other text was shown: ${wrong[0]?.slice(0, 200)}`,
    );
    await context.close();
  });
}

test('a seasonal prayer missing in the season shows the notice and never a substitute', async t => {
  // Each pair is a slug with no text in that season but with one in another.
  const cases = [];
  for (const season of [
    'advent',
    'christmas',
    'lent',
    'easter',
    'pentecost',
    'pascha',
  ]) {
    const now = await data.seasonInstant(BASE, season);
    const slug = data.seasonalSlugs.find(
      candidate => !data.prayerFile(candidate, season),
    );
    if (now && slug) cases.push([slug, now, season]);
  }
  if (cases.length === 0) t.skip('every season has every prayer');
  for (const [slug, now, season] of cases) {
    const { context, page } = await load(`/${encodeURIComponent(slug)}`, now);
    await until(async () => (await prayerText(page)).includes(MISSING), {
      what: `${slug} in ${season}`,
    });
    const long = (await frames(page)).filter(f => f.prayer.length > 300);
    assert.equal(long.length, 0, `${slug} in ${season}`);
    assert.equal(new URL(page.url()).pathname, `/${encodeURIComponent(slug)}`);
    await context.close();
  }
});

test('days outside the calendar: the notToday notice', async () => {
  for (const date of await data.uncoveredDates(BASE)) {
    for (const [url, at] of [
      [`/?date=${date}`, '2026-12-22T10:00:00'],
      ['/', `${date}T10:00:00`],
    ]) {
      const home = await load(url, at);
      await until(async () => (await mainText(home.page)).includes(NOT_TODAY), {
        what: `home ${url} ${at}`,
      });
      assert.deepEqual(home.seen.errors, [], date);
      await home.context.close();
    }
    const seasonal = await load(
      `/wtorek-1-jutrznia?date=${date}`,
      '2026-12-22T10:00:00',
    );
    await until(async () => (await prayerText(seasonal.page)).length > 300, {
      what: 'the ordinary text',
    });
    assert.ok(
      (await mainText(seasonal.page)).includes(NOT_TODAY),
      'seasonal prayer carries the notice',
    );
    await seasonal.context.close();
    const custom = await load(
      `/benedykt-jutrznia?date=${date}`,
      '2026-12-22T10:00:00',
    );
    await until(async () => (await prayerText(custom.page)).length > 300, {
      what: 'the custom text',
    });
    assert.ok(
      !(await mainText(custom.page)).includes(NOT_TODAY),
      'custom prayers do not depend on the calendar',
    );
    await custom.context.close();
  }
});
