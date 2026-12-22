// Recovery from a failed installation, a tab left open over two releases and a hung network.
const { test } = require('node:test');
const assert = require('assert/strict');
const http = require('http');
const { MARKER2 } = require('../lib/build');
const {
  chromium,
  open,
  until,
  waitReady,
  mainText,
  prayerText,
  push,
} = require('../lib/browser');
const { startServer } = require('../lib/server');
const { deployment } = require('../lib/swap');

const PRAYER = '/benedykt-jutrznia';
const installed = page =>
  page.evaluate(async () =>
    Boolean((await navigator.serviceWorker.getRegistration())?.active),
  );

/** A first visit during which one application file cannot be fetched. */
async function failedInstallation(browser, base) {
  const { context, page } = await open({ browser, base });
  let refused = 0;
  const refuse = route => {
    if (!route.request().serviceWorker()) return route.fallback();
    refused += 1;
    return route.fulfill({ status: 503, body: 'unavailable' });
  };
  await context.route('**/chevron-right.svg', refuse);
  await page.goto('/');
  await until(() => refused > 0, { what: 'the worker to ask for the file' });
  await until(
    () =>
      page.evaluate(
        async () => !(await navigator.serviceWorker.getRegistration()),
      ),
    { what: 'the failed installation to be discarded' },
  );
  await context.unroute('**/chevron-right.svg', refuse);
  return { context, page };
}

test('a failed installation is retried by itself, and at once when the connection returns', async () => {
  const server = await startServer(process.env.E2E_BUILD_DIR, 4112);
  const browser = await chromium.launch();
  const base = 'http://localhost:4112';
  try {
    const later = await failedInstallation(browser, base);
    await later.page.clock.fastForward(31_000);
    await until(() => installed(later.page), {
      what: 'the retry after half a minute',
    });
    await waitReady(later.page);

    // Well before the half minute is over, so only the event can cause it.
    const online = await failedInstallation(browser, base);
    await online.page.evaluate(() => window.dispatchEvent(new Event('online')));
    await until(() => installed(online.page), {
      what: 'the retry on reconnection',
      timeout: 10_000,
    });
    await waitReady(online.page);
  } finally {
    await browser.close();
    await server.stop();
  }
});

test('a tab two content releases behind still opens texts offline', async () => {
  const app = deployment(4113);
  try {
    await app.deploy(process.env.E2E_BUILD_DIR);
    const { context, page: oldTab } = await app.launch();
    await oldTab.goto('/');
    await waitReady(oldTab);
    await oldTab.evaluate(() => (window.__same = true));
    const activeVersion = () =>
      oldTab.evaluate(async () => {
        const meta = await caches.open('rkk-meta');
        const key = (await meta.keys()).find(r =>
          r.url.includes('/__rkk/content-'),
        );
        return (await (await meta.match(key)).json()).version;
      });
    for (const directory of [
      process.env.E2E_BUILD_DIR_CONTENT,
      process.env.E2E_BUILD_DIR_CONTENT2,
    ]) {
      const before = await activeVersion();
      await app.deploy(directory);
      const tab = await context.newPage();
      await tab.goto('/');
      await until(async () => (await activeVersion()) !== before, {
        what: 'the next release',
        timeout: 60_000,
      });
      await tab.close();
    }
    await context.setOffline(true);
    await push(oldTab, PRAYER);
    await until(async () => (await prayerText(oldTab)).includes(MARKER2), {
      what: 'the newest stored text in the old tab',
    });
    assert.equal(
      await oldTab.evaluate(() => window.__same),
      true,
      'the old tab was reloaded',
    );
  } finally {
    await app.dispose();
  }
});

test('an unknown address on a network that never answers gets a page after about 8 seconds', async () => {
  const app = deployment(4114);
  const sockets = new Set();
  const silent = http.createServer(() => {});
  silent.on('connection', socket => sockets.add(socket));
  try {
    await app.deploy(process.env.E2E_BUILD_DIR);
    const { page } = await app.launch();
    await page.goto('/');
    await waitReady(page);
    await app.stop();
    await new Promise(resolve => silent.listen(4114, resolve));

    let from = Date.now();
    await page.goto(PRAYER, { waitUntil: 'commit' });
    assert.ok(Date.now() - from < 3000, 'a stored page waited for the network');

    from = Date.now();
    await page.goto('/nowa-modlitwa-ktorej-nie-ma', {
      waitUntil: 'commit',
      timeout: 30_000,
    });
    const took = Date.now() - from;
    assert.ok(took > 7000 && took < 12_000, `the page came after ${took} ms`);
    await until(async () => /Jesteś offline/.test(await mainText(page)), {
      what: 'the offline notice',
      timeout: 30_000,
    });
  } finally {
    sockets.forEach(socket => socket.destroy());
    silent.close();
    await app.dispose();
  }
});
