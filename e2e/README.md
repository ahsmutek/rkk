# Browser tests

Production builds, a real service worker and Chromium (Playwright). Needs **Node 24**.

```sh
yarn                      # once, in the repository root
cd e2e && npm ci && npx playwright install chromium
```

## Running

| Command (in `e2e/`)      | What                                         |
| ------------------------ | -------------------------------------------- |
| `npm test`               | the lasting suite (also `yarn test:e2e`)     |
| `npm run test:migration` | comparison with, and upgrade from, `3b11dc8` |

One file: `npm test -- state` or `npm run test:migration -- upgrade` (part of the path).
One test: `E2E_ONLY='reading position' npm test -- state`.

Builds go to `.out/builds`, one set per state of the sources; old sets can be deleted.
Ports 4104 and 4110-4117 must be free. `E2E_SOURCE_DIR` tests another copy of the
tree, `E2E_BUILD_DIR` (and `_CONTENT`, `_CONTENT2`, `_CODE`, `_SCHEMA`) reuses builds.

## What is covered

**Lasting** (`specs/`, `swap/`). Expected texts come from the current sources, so
editing or adding prayers and calendar years needs no change here.

- first visit, returning visit, no layout shift, no prefetching;
- every text in every season, online and offline; public URLs; `/api/config`;
- dates: no flash of another day, midnight, Saturday 15:00, season changes, `?date`,
  another timezone, back and forward;
- reading position, section links, the slow-loading notice, settings, wake lock,
  console errors;
- interrupted or damaged downloads, eviction, full storage;
- updates of code, one prayer and the content schema; failed worker installation;
  a tab two releases behind; a network that never answers; a reload during the
  first activation.

**Migration** (`migration/`). Builds the previous release into `.out/baseline-3b11dc8`
(`git archive`, its lockfile; needs the network once) or uses `E2E_BASELINE_DIR`.
It compares every text, a set of pages (text, links, pixels), stored settings, old
addresses and the API; upgrades a real installation of the old worker, also with a
full disk; and measures before and after (`.out/results`; run alone, after the rest). It assumes the texts and
calendar are still those of `3b11dc8`: after content is edited its differences are
expected, and the suite has done its job.

## By hand

Use `yarn build && yarn start` (`yarn dev` has no service worker).

**Offline.** Open the home page, wait until DevTools > Application > Cache storage
has `rkk-content-s…` filled, stop the server (or tick Network > Offline), then
reload, open prayers never visited, and close and reopen the tab. To start over:
Application > Storage > Clear site data.

**Scheduled changes.** The app follows the device clock. Set the computer clock to a
minute before the boundary (midnight, Saturday 15:00, the start of a season), open a
page and wait, or switch away and back. The visible prayer should follow without a
reload and keep the scroll position. `?date=2026-12-24` pins a day instead.

**Updates.** Keep a tab open, edit a prayer, build and start again, return to the tab
and open the prayer in a new one.

## Not covered

- Safari, iOS and installed-app behaviour: storage eviction after weeks, discarding
  in the background, the real wake lock. Test on a phone.
- Real slow or captive networks, and a real full disk (the quota is simulated).
- Whether a text or calendar entry is liturgically right.
- Fonts in pixel comparisons (both sides use system fonts).
- Production hosting: CDN caching and headers.
