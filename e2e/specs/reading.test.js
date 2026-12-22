// Where a text opens: at the section in the address, at the saved position, and
// what is shown while it is slow to arrive. Real clock throughout: the faked one
// empties performance.getEntriesByType('navigation') and owns the timers.
const { test, before, after } = require('node:test');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { SOURCE } = require('../lib/env');
const { chromium, open, until, prayerText } = require('../lib/browser');

const CUSTOM = path.join(SOURCE, 'src/data/custom');
const LOADING = fs
  .readFileSync(path.join(SOURCE, 'src/consts/copy.ts'), 'utf8')
  .match(/\bloading: '([^']+)'/)[1];

/** The prayer with the most section anchors, and its second one. */
function anchored() {
  const [best] = fs
    .readdirSync(CUSTOM)
    .filter(name => name.endsWith('.mdx'))
    .map(name => ({
      slug: name.slice(0, -4),
      ids: [
        ...fs
          .readFileSync(path.join(CUSTOM, name), 'utf8')
          .matchAll(/<div id="([^"]+)"/g),
      ].map(match => match[1]),
    }))
    .sort((a, b) => b.ids.length - a.ids.length);
  return { slug: best.slug, id: best.ids[1] };
}

let browser;
before(async () => (browser = await chromium.launch()));
after(() => browser.close());

const start = () => open({ browser, at: null, serviceWorkers: 'block' });
const long = page =>
  until(async () => (await prayerText(page)).length > 1000, {
    what: 'a long prayer',
  });
const scrollY = page => page.evaluate(() => window.scrollY);
const isAt = (page, y) =>
  until(async () => Math.abs((await scrollY(page)) - y) < 5, {
    timeout: 5000,
    what: `position ${y}`,
  });

test('an address with a section opens with that section at the top edge', async () => {
  const { slug, id } = anchored();
  const { context, page, seen } = await start();
  await page.goto(`/${slug}#${id}`);
  await until(
    () =>
      page.evaluate(anchor => {
        const element = document.getElementById(anchor);
        return element && Math.abs(element.getBoundingClientRect().top) < 2;
      }, id),
    { what: `#${id} at the top` },
  );
  assert.ok((await scrollY(page)) > 500, 'the section is not further down');
  assert.deepEqual(seen.errors, []);
  await context.close();
});

test('an unknown or malformed section stays at the top, without errors', async () => {
  const { slug } = anchored();
  for (const hash of ['nie-ma-takiej-sekcji', '%E0%A4%A', '%']) {
    const { context, page, seen } = await start();
    await page.goto(`/${slug}#${hash}`);
    await long(page);
    await page.waitForTimeout(500);
    assert.equal(await scrollY(page), 0, hash);
    assert.deepEqual(seen.errors, [], hash);
    await context.close();
  }
});

test('back between two full page loads restores the position of each prayer', async () => {
  const { context, page, seen } = await start();
  const visit = async (url, y) => {
    await page.goto(url);
    await long(page);
    assert.equal(await scrollY(page), 0, `${url} opened from its address`);
    await page.evaluate(to => window.scrollTo(0, to), y);
  };
  await visit('/droga-krzyzowa', 900);
  await visit('/droga-swiatla', 1700);
  await page.goBack();
  await long(page);
  await isAt(page, 900);
  await page.goForward();
  await long(page);
  await isAt(page, 1700);
  assert.deepEqual(seen.errors, []);
  await context.close();
});

test('a slow text is announced after about 1.5 s, until it arrives', async () => {
  const { context, page, seen } = await start();
  let release;
  const released = new Promise(resolve => (release = resolve));
  await context.route('**/content/custom.*.json', async route => {
    await released;
    await route.continue();
  });
  // When the status line appears, and when it first says something.
  await page.addInitScript(() => {
    window.__status = {};
    new MutationObserver(() => {
      const status = document.querySelector('main [role=status]');
      if (!status) return;
      window.__status.shown ??= performance.now();
      if (status.textContent) window.__status.spoke ??= performance.now();
    }).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  await page.goto('/droga-krzyzowa');
  const status = page.locator('main [role=status]');
  await until(async () => (await status.textContent()) === LOADING, {
    timeout: 5000,
    what: LOADING,
  });
  const { shown, spoke } = await page.evaluate(() => window.__status);
  assert.ok(
    spoke - shown > 1300 && spoke - shown < 2500,
    `announced after ${Math.round(spoke - shown)} ms`,
  );
  release();
  await long(page);
  assert.equal(await page.getByText(LOADING).count(), 0);
  assert.deepEqual(seen.errors, []);
  await context.close();
});
