# Final report: static, offline-first Oficjum (2026-12-22)

The app is now a set of static pages plus a prayer book that each device
downloads once. No page uses ISR or runs on a server. All 521 texts work
offline, and an open page follows the date, Saturday 15:00 and the season by
itself. Public URLs and prayer texts are unchanged.

Nothing has been pushed or deployed. Before deployment,
check a Vercel preview (section 14).

Related: `ARCHITECTURE.md` (design) and `MAINTENANCE.md` (how to add content and
rules).

## 1. Why ISR usage was so high

Confirmed in the old code and build:

- 298 pages were regenerated on request at most once an hour, although their content only
  changes with a deployment.
- The home page carried 1.81 MB of data, because it included the text of every
  prayer. `/inne` carried 883 KB and `/czytania` 564 KB.
- The logo and back links made every page prefetch that 1.81 MB. The home page
  also prefetched 56 prayers.

Not confirmed: how these add up to exactly 1.15M reads. Vercel counts reads in
8 KB units, so one read of the home data would cost about 220. Some 5,000 reads
a month would explain the figure. The share of bots and of `/api/config` callers
is unknown.

A related bug: the season of a prayer was chosen when its page was built or
regenerated, not from the reader's date, so `?date` was ignored in the text.

## 2. How it works now

- **Content.** The build compiles 521 documents into 12 files: one for each season
  with texts, one for custom prayers, one for each reading volume. A file's name
  contains a hash of its content, so it changes only when its texts do.
- **Unchanged URLs.** `/[slug]` is one static page for every prayer. In the browser
  it takes the slug, looks for a custom prayer, then for the text of the current
  season. If the season has none, it says so and never shows another season's text.
- **Offline.** The page downloads all 12 files in the background, checks each hash
  and switches to the new set only when it is complete. An interrupted download
  resumes, and the old set keeps working until then.
- **Versions.** The app files and the content are versioned separately. A changed
  prayer downloads one content file; a code change downloads no content.
- **Service worker.** It serves the pages and app files. The previous app version is
  kept for tabs that are still open. The app never reloads itself.

## 3. Time rules

| Rule                                                                 | Changes at                          |
| -------------------------------------------------------------------- | ----------------------------------- |
| Day, liturgical season, week 1 or 2, feast and calendar notes        | local midnight                      |
| Sunday's office starts on Saturday                                   | Saturday 15:00                      |
| Day header and calendar page keep the actual day                     | local midnight                      |
| 14-day text rotation (`WeeklyRotation`), ignores `?date` as before   | every 14 days, 01:00 in summer time |
| `?date=yyyy-MM-dd` fixes the day; no Saturday rule                   | never                               |
| Benedictus, Magnificat, versicles, intercessions, blessing           | follow the day and season above     |
| Dates outside the calendar use ordinary-time texts and show a notice | local midnight                      |

One timer waits for the next change. The app also recalculates when a page
returns to the foreground, and regularly checks for a changed clock or timezone.
The open prayer is replaced in place, keeping the URL and reading position.

## 4. Existing installations

The new worker has the same address and scope, so nobody has to reinstall. It
waits until the old one is no longer in use, because forcing it out blocked
pages for 5 minutes in tests. It then deletes the old caches. Settings are kept.
This was tested in Chromium with the real old release, also with a full disk.

## 5. Before and after

Measured with a local production server and Chromium. "After" is build
`e485446c121a`.

| Metric                            | Before                | After                     |
| --------------------------------- | --------------------- | ------------------------- |
| ISR prayer / reading routes       | 177 / 120             | 0 / 0                     |
| ISR routes in total               | 298                   | 0                         |
| Static pages generated            | 305                   | 10                        |
| Home page data                    | 1.81 MB               | 16 B                      |
| Home HTML, brotli                 | 131 KB                | 1.7 KB                    |
| `/inne` page data                 | 883 KB                | 16 B                      |
| `/czytania` page data             | 564 KB                | 16 B                      |
| Initial JavaScript on `/`, gzip   | 250 KB                | 259 KB                    |
| Prayer pages prefetched           | 56                    | 0                         |
| First visit                       | 167 requests, 5.95 MB | 105 requests, 3.19 MB     |
| Returning visit                   | 89 requests           | 20 requests               |
| Offline content, raw / brotli     | visited pages only    | 5.01 MB / 0.68 MB         |
| Offline files                     | 109 app files         | 72 app files + 12 content |
| Storage after the first visit     | 8.7 MB, incomplete    | 10.4 MB, complete         |
| Server dependencies               | ISR + `/api/config`   | `/api/config` only        |
| All prayers and readings offline  | no                    | yes                       |
| Automatic time and season changes | no                    | yes                       |
| Layout shift, home / prayer       | 0.074 / 0.020         | 0.001 / 0.002             |

The JavaScript grew by 9 KB because it now contains the listings and offline
code that replace the page data. Banner images are 1.22 MB of the first visit;
recompressing them is the largest remaining saving (optional).

## 6. Test results

On Node 24.2:

- Unit tests: 308 of 308. Type check, lint and formatting are clean.
- Permanent browser suite: 68 of 68.
- Comparison with, and upgrade from, the old release: 8 of 8.
- Production build: passes, with no prerender (ISR) routes and one function.
- All 521 texts match the old release. 25 pages at two screen sizes match it
  pixel for pixel when both use system fonts.

Every requirement in the specification passed except these:

| Requirement                                              | Status                              |
| -------------------------------------------------------- | ----------------------------------- |
| Timezones whose clock goes back at midnight (Havana)     | FAIL, accepted: up to 1 h late      |
| The Noto Serif setting shows that font                   | FAIL, same as before: see section 9 |
| Vercel usage and live headers                            | BLOCKED: needs a deployment         |
| Phones, installed app on iOS and Android, real wake lock | NOT TESTED                          |
| Safari, Firefox, screen readers                          | NOT TESTED                          |
| Self-hosted fonts compared with Google's                 | NOT TESTED                          |

## 7. Who did what, and the reviews

Five agents built the parts: content (A), time (B), pages (C), offline (D) and
browser tests (E). Four others reviewed the result independently.

| Review       | Main findings                                                                                                          | Result                 |
| ------------ | ---------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| Offline      | failed worker install retried too late; tab two releases behind lost texts; full disk kept old caches; hanging network | fixed                  |
| Time         | seven code changes that the tests would have missed                                                                    | tests added            |
| Functional   | section links opened at the top; lost reading position; blank page on a slow network                                   | fixed                  |
| Architecture | Vercel no longer supports the old Node versions; maintenance guide missing                                             | Node 24; guide written |
| Final run    | a reload during the first worker's activation left that tab without a worker                                           | fixed                  |

Accepted without a fix: the Havana case; update checks pause if the clock is
set far back; malformed URL escapes offline; no hash check on images and icons;
without JavaScript only the title is shown.

## 8. Changes readers may notice

- `?date` now also selects the prayer text and the starting day in the calendar.
- Reading links on `/czytania` work; every one was broken before.
- An unknown address answers with status 200 and goes to the home page. Before,
  it was 404 and then the home page.
- Reloading a section link after scrolling keeps the reading position.
- Two new messages: "Wczytywanie…" when a text is slow, and a notice when a prayer
  has no text in the current season.

## 9. For the owner of the content

Nothing here was changed.

- **Calendar:** covers 2021-09-01 to 2027-12-31, except 2024-11-05. After the last
  day the app shows ordinary-time texts with a notice.
- **Week numbers to check:** 2027-05-24 to 2027-05-29. The Sunday before is week 1,
  but these days are week 2, except Thursday 2027-05-27, which is week 1. In 2026
  the same days all kept the Sunday's week.
- `variant` is missing from 2025 to 2027, so octave prayers always show the second
  alternative, as in the old app. Is that intended?
- 14 calendar links lead to texts that do not exist, three of them in 2027:
  2027-01-13, 2027-02-02 and 2027-12-31. Some contain an unfilled `{letter}`.
- Seasons to check: 2022-03-01, 2023-04-01, 2023-04-02, 2023-06-01, 2024-05-25.
- `<Maranatha/>` is used in two vigil texts but does not exist.
- `narodzenie-panskie-jutrznia.mdx:154` contains a leftover `console.log`.
- The Noto Serif setting has never worked, because the app asks for `NotoSerif`.
  Fixing the name would change what those readers see.

## 10. Other limitations

- An open prayer keeps its text during a content update; the new one shows the
  next time a prayer is opened.
- Browsers may delete stored data, above all on iOS after weeks without use. The
  app downloads it again when it is online.
- Damaged settings for optional content in the browser's storage are not handled,
  as before.

## 11. Changed files

47 existing files, apart from `yarn.lock`, plus the new ones.

- **Project:** `package.json`, `yarn.lock`, `.gitignore`, `jest.config.js`,
  `next.config.js`, `README.md`, `.github/workflows/integrate.yml`.
  `next-pwa` was removed, `jest-environment-jsdom` added and
  `eslint-plugin-jsx-a11y` updated to 6.10.2.
- **Pages:** `src/pages/` `index`, `[slug]`, `inne/index`, `czytania/index`,
  `czytania/[slug]`, `ustawienia/index`, `_app`, `_document`.
- **Layout components:** `CalendarFacade`, `CustomPrayersGroup`,
  `CustomPrayersList`, `ExtendedInfo`, `GoBackButton`, `InfoForDay`,
  `InfoForDayFacade`, `Layout`, `LinksGroup`, `PrayerPage`, `PrayersInWeek`,
  `PrayersList`, `ReadingsList`, `SeasonPrayersGroup`, `SettingsLink`,
  `StyledLink`, `Title`.
- **Prayer components:** `Benedictus`, `BlessingAndConcludingVersicle`,
  `CustomIntercessions`, `Magnificat`, `OpeningVersicle`, `WeeklyRotation`.
- **Other changed files:** `src/consts/copy.ts`, `src/styles/index.css`,
  `src/utils/date.ts`.
- **New:** `src/content/`, `src/time/`, `src/offline/`, `src/sw/`, `scripts/`,
  `e2e/`, `docs/`, `public/fonts/`, `public/pwa/android-chrome-72x72.png`,
  `src/utils/useInitialScroll.ts`, and in `src/components/layout/`
  `LoadingNotice`, `OfflineNotice`, `usePrayerText` and their tests.
- **Deleted, no longer used:** `src/utils/` `date.spec.ts`,
  `getPrayerDataFromMeta.ts`, `getReadingDataFromMeta.ts`, `mdxUtils.ts`,
  `mocks.ts`, `url.ts`; and `types.d.ts`.

Prayer texts (`src/data`) and calendar data (`src/calendar`) are unchanged.

## 12. Expected Vercel usage

These are estimates for 12 users with 5 launches a day, not deployment evidence.

| Metric               | Recorded     | Expected                                                    |
| -------------------- | ------------ | ----------------------------------------------------------- |
| ISR reads / writes   | 1.15M / 2.1K | none, because no ISR route exists                           |
| Function invocations | 11.6K        | only calls to `/api/config`                                 |
| Fast Origin Transfer | 9.12 GB      | only `/api/config`, 126 KB compressed per call              |
| CDN requests         | 108K         | about 11K, plus bots                                        |
| Fast Data Transfer   | 3.84 GB      | tens of MB, plus about 3 MB per new installation, plus bots |

The app itself never calls `/api/config`. Who does, and how often, is unknown.

## 13. Production build

`yarn build` generates the content, builds the pages and writes the service
worker. Vercel's own build tool, run locally before the last fixes, also
produced no ISR routes and one function, and included `sw.js`.

## Next.js 16

After this report was first written, Next.js was upgraded from 14.0.3 to 16.5.3,
because version 14 no longer gets security fixes. React stays at 18.2; Next.js 17
will need React 19.

- Builds use Turbopack. Jest uses `next/jest`, so the Babel configuration is gone.
  `yarn lint` runs ESLint directly.
- All unit and browser tests pass, as does an update from the Next.js 14 build.
- The sizes in section 5 are from Next.js 14. With 16, before the 2027 calendar, a
  first visit took 125 requests and 3.17 MB, and the home page loaded 262 KB of
  JavaScript (gzip).

## 14. Before deployment

1. **Install with Yarn 1.** The project pins Yarn 1.22.22 for Volta, so `yarn` uses
   it. Commit `yarn.lock` together with `package.json`. Yarn 4 would convert the
   lockfile to a format that a locked Yarn 1 install rejects.
2. **Check a Vercel preview:** `/sw.js` and `/content/manifest.json` answer with
   `max-age=0, must-revalidate`, content files with `immutable`; a prayer you have
   never opened works offline.
3. **Check on phones:** update an installed app on iOS and Android, open it offline,
   and leave a prayer open over Saturday 15:00.
4. **After deployment,** watch ISR reads, function calls and `/api/config` for a few
   days.

**Readiness:** the code is ready for a preview deployment.
Production should wait for steps 2 and 3.
