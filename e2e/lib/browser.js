// Contexts, clock, readiness and page reading shared by all scenarios.
const fs = require('fs');
const { BASE, NOW, SCHEMA } = require('./env');
const { chromium } = require('playwright');

const CONTEXT = {
  locale: 'pl-PL',
  timezoneId: 'Europe/Warsaw',
  colorScheme: 'light',
  viewport: { width: 390, height: 844 },
};
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const normalize = text =>
  (text || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n\s*/g, '\n')
    .trim();

/** Waits in Node, so it works while the page's clock is paused. */
async function until(check, { timeout = 15_000, what = 'condition' } = {}) {
  const deadline = Date.now() + timeout;
  let last;
  for (;;) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    if (Date.now() > deadline)
      throw new Error(
        `Timed out waiting for ${what}${last ? `: ${last.message}` : ''}`,
      );
    await sleep(50);
  }
}

/** Collects what must never happen: errors, framework data requests, Google. */
function watch(context) {
  const seen = { errors: [], forbidden: [], requests: [], failed: [] };
  context.on('requestfailed', request => seen.failed.push(request.url()));
  context.on('request', request => {
    const url = request.url();
    seen.requests.push({ url, fromWorker: Boolean(request.serviceWorker()) });
    if (
      /\/_next\/data\/|googleapis\.com|gstatic\.com|google-analytics|googletagmanager/.test(
        url,
      )
    ) {
      seen.forbidden.push(url);
    }
  });
  const attach = page => {
    page.on('pageerror', error =>
      seen.errors.push(`${page.url()} ${error.message.slice(0, 300)}`),
    );
    page.on('console', message => {
      if (message.type() === 'error')
        seen.errors.push(`${page.url()} ${message.text().slice(0, 300)}`);
    });
  };
  context.pages().forEach(attach);
  context.on('page', attach);
  return seen;
}

/**
 * `at`: a local Warsaw time for the page clock, or null for the real one.
 * `profile`: a persistent directory.
 */
async function open({
  browser,
  profile,
  at = NOW,
  base = BASE,
  serviceWorkers = 'allow',
  ...options
} = {}) {
  const settings = { ...CONTEXT, baseURL: base, serviceWorkers, ...options };
  const context = profile
    ? await chromium.launchPersistentContext(profile, settings)
    : await browser.newContext(settings);
  const seen = watch(context);
  const page = context.pages()[0] || (await context.newPage());
  if (at) await page.clock.install({ time: new Date(at) });
  return { context, page, seen };
}

/** The whole application and every text are stored on the device. */
async function waitReady(page, { timeout = 60_000, schema = SCHEMA } = {}) {
  const ready = until(
    () =>
      page.evaluate(async version => {
        const registration = await navigator.serviceWorker.getRegistration();
        if (!registration?.active || !navigator.serviceWorker.controller)
          return false;
        const meta = await (
          await caches.open('rkk-meta')
        ).match(`/__rkk/content-s${version}`);
        if (!meta) return false;
        const manifest = await meta.json();
        const content = await caches.open(`rkk-content-s${version}`);
        const stored = new Set(
          (await content.keys()).map(request => new URL(request.url).pathname),
        );
        return Object.values(manifest.bundles).every(bundle =>
          stored.has(bundle.url),
        );
      }, schema),
    { timeout, what: 'offline preparation' },
  );
  // Say what was missing: a timeout alone cannot be diagnosed afterwards.
  await ready.catch(async error => {
    const state = await page
      .evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        const names = await caches.keys();
        const caching = {};
        for (const name of names)
          caching[name] = (await (await caches.open(name)).keys()).length;
        return {
          url: location.pathname,
          installing: registration?.installing?.state,
          waiting: registration?.waiting?.state,
          active: registration?.active?.state,
          controlled: Boolean(navigator.serviceWorker.controller),
          caching,
        };
      })
      .catch(reason => reason.message);
    error.message += ` ${JSON.stringify(state)}`;
    throw error;
  });
}

const mainText = async page =>
  normalize(await page.locator('main').innerText());
const PRAYER = 'main .whitespace-pre-line';
const prayerText = async page =>
  normalize(await page.locator(PRAYER).first().innerText({ timeout: 2000 }));

/** innerText that the old application's markup would have in the same place. */
const oracleText = async (page, html) =>
  normalize(
    await page.evaluate(
      ([selector, markup]) => {
        const live = document.querySelector(selector);
        const template = document.createElement('template');
        template.innerHTML = markup;
        const copy = live.cloneNode(false);
        copy.classList.remove('invisible');
        copy.innerHTML = template.content.firstElementChild.innerHTML;
        live.after(copy);
        const text = copy.innerText;
        copy.remove();
        return text;
      },
      [PRAYER, html],
    ),
  );

/** Waits for the open prayer to read like `html`; fails with the first differing line. */
async function expectPrayer(page, html, label, timeout = 8_000) {
  let actual = '';
  let expected = '';
  await until(
    async () => {
      expected = await oracleText(page, html);
      actual = await prayerText(page);
      return actual === expected;
    },
    { timeout, what: label },
  ).catch(() => {
    const [a, e] = [actual.split('\n'), expected.split('\n')];
    let i = 0;
    while (i < e.length && a[i] === e[i]) i += 1;
    throw new Error(
      `${label}: line ${i + 1}: expected ${JSON.stringify(
        e[i],
      )}, got ${JSON.stringify(a[i])}`,
    );
  });
}

/** Client-side navigation, as a link click does it. */
const push = (page, url) =>
  page.evaluate(to => window.next.router.push(to), url);

async function setVisibility(page, state) {
  await page.evaluate(value => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => value,
    });
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => value === 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
    if (value === 'visible') window.dispatchEvent(new Event('focus'));
  }, state);
}

const pageShow = page =>
  page.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent('pageshow', { persisted: true }),
    ),
  );

/** Errors other than the browser's own note about a request that failed offline. */
const realErrors = seen =>
  seen.errors.filter(
    error =>
      !/Failed to load resource: net::ERR_INTERNET_DISCONNECTED/.test(error),
  );
/** Offline, only the checks for something newer may try the network and fail. */
const unexpectedFailures = seen =>
  seen.failed.filter(
    url => !/\/(content\/manifest\.json|sw\.js|api\/config)/.test(url),
  );

const writeResult = (name, data) => {
  const { OUT } = require('./env');
  fs.mkdirSync(`${OUT}/results`, { recursive: true });
  fs.writeFileSync(
    `${OUT}/results/${name}.json`,
    JSON.stringify(data, null, 1),
  );
};

module.exports = {
  chromium,
  until,
  sleep,
  normalize,
  open,
  watch,
  waitReady,
  mainText,
  prayerText,
  oracleText,
  expectPrayer,
  realErrors,
  unexpectedFailures,
  push,
  setVisibility,
  pageShow,
  writeResult,
  PRAYER,
};
