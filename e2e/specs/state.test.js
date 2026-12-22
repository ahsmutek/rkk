// Unknown addresses offline, reading position, and resetting the settings.
const { test, before, after } = require('node:test');
const assert = require('assert/strict');
const {
  chromium,
  open,
  until,
  waitReady,
  prayerText,
  mainText,
  push,
  realErrors,
  setVisibility,
} = require('../lib/browser');

let browser;
before(async () => (browser = await chromium.launch()));
after(() => browser.close());

const long = page =>
  until(async () => (await prayerText(page)).length > 1000, {
    what: 'a long prayer',
  });
const scrollY = page => page.evaluate(() => window.scrollY);

test('offline an unknown address shows the notice; online, where the server lacks it too, home', async () => {
  const { context, page, seen } = await open({ browser });
  await page.goto('/');
  await waitReady(page);
  await context.setOffline(true);
  for (const url of [
    '/nie-ma-takiej-modlitwy',
    '/czytania/nie-ma-takiego-czytania',
  ]) {
    await page.goto(url);
    await until(async () => /Jesteś offline/.test(await mainText(page)), {
      what: `${url}: the notice`,
    });
    await page.waitForTimeout(500);
    assert.equal(
      new URL(page.url()).pathname,
      url,
      'redirected although the server was not asked',
    );
  }
  await context.setOffline(false);
  await until(() => new URL(page.url()).pathname === '/', {
    what: 'home once the server answers',
  });
  assert.deepEqual(realErrors(seen), []);
  await context.close();
});

test('reloading a prayer restores the reading position, online and offline', async () => {
  // Real clock: the faked one also empties performance.getEntriesByType('navigation'),
  // by which the app tells a reload from a new visit.
  const { context, page } = await open({ browser, at: null });
  await page.goto('/droga-krzyzowa');
  await waitReady(page);
  for (const offline of [false, true]) {
    await context.setOffline(offline);
    await long(page);
    await page.evaluate(() => window.scrollTo(0, 900));
    await page.reload();
    await long(page);
    await until(async () => Math.abs((await scrollY(page)) - 900) < 5, {
      what: `position after reload, offline=${offline}`,
      timeout: 5000,
    });
  }
  // A newly opened address starts at the top.
  await push(page, '/benedykt-jutrznia');
  await long(page);
  await until(async () => (await scrollY(page)) === 0, {
    what: 'top of the next prayer',
    timeout: 5000,
  });
  await page.goto('/droga-swiatla');
  await long(page);
  assert.equal(await scrollY(page), 0);
  await context.close();
});

test('resetting the settings leaves no trace of the old font, size or theme', async () => {
  const { context, page } = await open({ browser, serviceWorkers: 'block' });
  const click = name => page.getByRole('button', { name, exact: true }).click();
  const look = () =>
    page.evaluate(() => {
      const text = document.querySelector('main .whitespace-pre-line h1');
      return {
        family: getComputedStyle(text)
          .fontFamily.split(',')[0]
          .replace(/"/g, ''),
        root: document.documentElement.style.fontFamily
          .split(',')[0]
          .replace(/"/g, ''),
        size: getComputedStyle(document.documentElement).fontSize,
        dark: document.documentElement.classList.contains('dark'),
        stored: [
          localStorage.fontFamily,
          localStorage.fontSize,
          localStorage.theme,
        ].join(' | '),
      };
    });
  await page.goto('/ustawienia');
  await until(async () => (await look()).size === '16px', { what: 'settings' });
  const initial = await look();
  await click('NotoSerif');
  await click('+');
  await click('Przełącz na ciemny');
  assert.equal((await look()).family, 'NotoSerif');
  await click('Resetuj ustawienia');
  await page.waitForTimeout(300);
  assert.deepEqual(await look(), initial, 'right after reset');
  await push(page, '/benedykt-jutrznia');
  await long(page);
  assert.deepEqual(await look(), initial, 'on a prayer');
  await page.reload();
  await long(page);
  await page.waitForTimeout(300);
  assert.deepEqual(await look(), initial, 'after reload');
  await context.close();
});

test('an open prayer asks for the wake lock and asks again on return', async () => {
  const { context, page } = await open({ browser, serviceWorkers: 'block' });
  await page.addInitScript(() => {
    window.__locks = { requested: 0, released: 0 };
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request: async () => {
          window.__locks.requested += 1;
          // Like a real sentinel, it announces its release.
          const sentinel = new EventTarget();
          sentinel.release = async () => {
            window.__locks.released += 1;
            sentinel.onrelease?.(new Event('release'));
          };
          return sentinel;
        },
      },
    });
  });
  await page.goto('/droga-krzyzowa');
  const locks = () => page.evaluate(() => window.__locks);
  await until(async () => (await locks()).requested >= 1, {
    what: 'the first request',
  });
  const first = (await locks()).requested;
  await setVisibility(page, 'hidden');
  await setVisibility(page, 'visible');
  await until(async () => (await locks()).requested > first, {
    what: 'a new request',
  });
  await context.close();
});

test('opening prayers keeps the optional content choice and follows it', async () => {
  const choice = '{"examinationOfConscience":true,"intercessions":false}';
  const read = async value => {
    const { context, page } = await open({ browser, serviceWorkers: 'block' });
    await page.goto('/ustawienia');
    if (value)
      await page.evaluate(
        v => localStorage.setItem('optionalContent', v),
        value,
      );
    const texts = [];
    await page.goto('/wtorek-1-nieszpory');
    await long(page);
    await page.waitForTimeout(300);
    texts.push(await prayerText(page));
    await push(page, '/wtorek-1-kompleta');
    await until(
      async () =>
        (await prayerText(page)) !== texts[0] &&
        (await prayerText(page)).length > 1000,
      { what: 'compline' },
    );
    await page.waitForTimeout(300);
    texts.push(await prayerText(page));
    await page.reload();
    await long(page);
    await page.waitForTimeout(300);
    const stored = await page.evaluate(() => localStorage.optionalContent);
    await context.close();
    return { texts, stored };
  };
  const usual = await read();
  const chosen = await read(choice);
  assert.equal(chosen.stored, choice, 'the saved choice was overwritten');
  assert.ok(
    chosen.texts[0].length < usual.texts[0].length,
    'intercessions are still shown',
  );
  assert.ok(
    chosen.texts[1].length !== usual.texts[1].length,
    'the examination of conscience setting is ignored',
  );
});

test('preferences are kept under the four keys the application has always used', async () => {
  const { context, page } = await open({ browser, serviceWorkers: 'block' });
  const click = name => page.getByRole('button', { name, exact: true }).click();
  const box = n =>
    page.locator('label:has(input[type=checkbox])').nth(n).click();
  const stored = () =>
    page.evaluate(() =>
      Object.fromEntries(Object.entries({ ...localStorage }).sort()),
    );
  await page.goto('/ustawienia');
  await until(async () => (await stored()).fontSize === '16', {
    what: 'the defaults',
  });
  await click('+');
  await click('NotoSerif');
  await click('Przełącz na ciemny');
  await box(0);
  await box(1);
  await page.reload();
  await page.waitForLoadState('networkidle');
  assert.deepEqual(await stored(), {
    fontFamily: 'NotoSerif, serif',
    fontSize: '18',
    optionalContent: '{"examinationOfConscience":true,"intercessions":false}',
    theme: 'dark',
  });
  await context.close();
});
