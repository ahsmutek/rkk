// Requests and bytes of a first load and a returning visit, and layout shift.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { open, sleep, until } = require('./browser');

/** Waits until no request has started for two seconds. */
async function quiet(seen) {
  let count = -1;
  let since = Date.now();
  await until(
    async () => {
      if (seen.requests.length !== count)
        [count, since] = [seen.requests.length, Date.now()];
      return Date.now() - since > 2000;
    },
    { timeout: 120_000, what: 'the network to become quiet' },
  );
}

async function record(base, profile, ready) {
  const { context, page, seen } = await open({ profile, base, at: null });
  const sizes = [];
  context.on('requestfinished', request =>
    sizes.push(
      request.sizes().then(
        size => size.responseBodySize + size.responseHeadersSize,
        () => 0,
      ),
    ),
  );
  await page.goto('/');
  await ready(page);
  await quiet(seen);
  const bytes = (await Promise.all(sizes)).reduce(
    (sum, size) => sum + Math.max(size, 0),
    0,
  );
  const result = {
    requests: seen.requests.length,
    fromServiceWorker: seen.requests.filter(request => request.fromWorker)
      .length,
    bytes,
    contentBundles: seen.requests.filter(r =>
      /\/content\/(?!manifest)/.test(r.url),
    ).length,
    storage: await page.evaluate(
      async () => (await navigator.storage.estimate()).usage,
    ),
  };
  await context.close();
  return { result, seen };
}

async function loadMetrics(base, ready) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rkk-metrics-'));
  try {
    const first = await record(base, profile, ready);
    const returning = await record(base, profile, ready);
    return {
      first: first.result,
      returning: returning.result,
      seen: [first.seen, returning.seen],
    };
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

async function layoutShift(browser, base, url) {
  const { context, page } = await open({
    browser,
    base,
    at: null,
    serviceWorkers: 'block',
  });
  await page.addInitScript(() => {
    window.__shift = 0;
    new PerformanceObserver(list => {
      for (const entry of list.getEntries())
        if (!entry.hadRecentInput) window.__shift += entry.value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await page.goto(url);
  await page.waitForLoadState('networkidle');
  await sleep(1000);
  const value = await page.evaluate(() => window.__shift);
  await context.close();
  return Math.round(value * 10000) / 10000;
}

module.exports = { loadMetrics, layoutShift };
