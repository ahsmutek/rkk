// Every document, rendered by the previous release and by this one, reads the same.
const { test } = require('node:test');
const assert = require('assert/strict');
const path = require('path');
const { BASE, NOW } = require('../lib/env');
const {
  chromium,
  open,
  until,
  prayerText,
  expectPrayer,
} = require('../lib/browser');
const { catalogue } = require('../lib/data');
const { plan, sweep, MISSING } = require('../lib/sweep');
const { oracle } = require('./lib/oracle');
const baseline = require('./lib/baseline');

test('all documents in all seasons match the old rendering', async () => {
  const old = catalogue(path.join(baseline.directory(), 'src/data'));
  const groups = await plan(BASE, old);
  const jobs = groups.flatMap(({ season, now, items }) =>
    items
      .filter(item => item.file)
      .map(item => ({ key: `${season} ${item.url}`, now, file: item.file })),
  );
  const expected = oracle(jobs);

  const browser = await chromium.launch();
  try {
    const { context, page, seen } = await open({
      browser,
      at: NOW,
      serviceWorkers: 'block',
    });
    await page.goto('/');
    await until(() => page.locator('main a').count(), { what: 'home' });
    const { visited, failures } = await sweep(
      page,
      groups,
      async (current, { url, file }, { season }) => {
        const label = `${season} ${url}`;
        if (file) await expectPrayer(current, expected[label], label, 5_000);
        else
          await until(
            async () => (await prayerText(current)).includes(MISSING),
            { timeout: 5_000, what: `${label}: missing notice` },
          );
      },
    );
    assert.deepEqual(failures, []);
    assert.ok(visited > 500, `visited ${visited}`);
    assert.deepEqual(seen.errors, []);
    await context.close();
  } finally {
    await browser.close();
  }
});
