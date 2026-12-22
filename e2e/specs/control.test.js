// A page that was loading while the very first worker activated has no worker.
// It must get one without another load, or it cannot work offline.
const { test } = require('node:test');
const assert = require('assert/strict');
const { chromium, open, until, push, mainText } = require('../lib/browser');

test('a reload that overlaps the first activation is still controlled, and works offline', async () => {
  const browser = await chromium.launch();
  let releaseInstall;
  const install = new Promise(resolve => (releaseInstall = resolve));
  let releaseDocument;
  const held = new Promise(resolve => (releaseDocument = resolve));
  try {
    const { context, page } = await open({ browser, at: null });
    let isDocumentAsked = false;
    // One URL, asked twice: by the installing worker and by the navigation.
    await context.route('**/kalendarz', async route => {
      if (route.request().serviceWorker()) await install;
      else {
        isDocumentAsked = true;
        await held;
      }
      await route.fallback();
    });
    await page.addInitScript(() => {
      const worker = navigator.serviceWorker;
      window.__atStart = Boolean(worker.controller);
      window.__claims = 0;
      worker.addEventListener('controllerchange', () => window.__claims++);
    });
    const isControlled = () =>
      page.evaluate(() => Boolean(navigator.serviceWorker.controller));

    await page.goto('/');
    await until(
      () =>
        page.evaluate(async () =>
          Boolean(
            (await navigator.serviceWorker.getRegistration())?.installing,
          ),
        ),
      { what: 'the installation' },
    );
    const navigation = page.goto('/kalendarz');
    await until(() => isDocumentAsked, { what: 'the navigation' });
    releaseInstall();
    // Asked in the worker: the page cannot be while it navigates.
    await until(
      () =>
        context
          .serviceWorkers()[0]
          .evaluate(() => self.registration.active?.state === 'activated'),
      { what: 'the activation' },
    );
    releaseDocument();
    await navigation;
    let loads = 0;
    page.on('domcontentloaded', () => loads++);
    await page.evaluate(() => (window.__sameDocument = true));
    assert.equal(
      await page.evaluate(() => window.__atStart),
      false,
      'the overlap was not reproduced',
    );
    await until(isControlled, { what: 'control without another load' });

    // A second request to repair must not take the page over again.
    await page.evaluate(() =>
      navigator.serviceWorker.controller.postMessage({ type: 'REPAIR' }),
    );
    await page.waitForTimeout(1000);
    assert.equal(await page.evaluate(() => window.__claims), 1);

    // Offline, without the HTTP cache: a page whose code is not loaded yet.
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await context.setOffline(true);
    const isLoaded = () =>
      page.evaluate(() =>
        performance
          .getEntriesByType('resource')
          .some(entry => entry.name.includes('/pages/ustawienia-')),
      );
    assert.equal(await isLoaded(), false, 'the code was loaded already');
    await push(page, '/ustawienia');
    await until(
      async () => (await mainText(page)).includes('Resetuj ustawienia'),
      { what: 'the settings page, offline' },
    );
    assert.equal(await page.evaluate(() => window.__sameDocument), true);
    assert.equal(loads, 0, 'the page was reloaded');
    await context.close();
  } finally {
    // A failed test must not leave requests held, or the browser cannot close.
    releaseInstall();
    releaseDocument();
    await browser.close();
  }
});
