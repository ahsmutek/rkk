# Architecture

Oficjum is a set of static pages plus static, content-hashed prayer bundles.
The browser decides which text to show from the local clock and calendar. There
is no ISR, no SSR and no `/_next/data`; the only function is `/api/config`.

```
src/data/**/*.mdx --generate-content--> public/content/<name>.<hash>.json + manifest.json
                                    \-> src/generated/{manifest,home,custom,readings}.json
next build --> static shells --generate-sw--> public/sw.js
page: clock + ?date -> TemporalState -> resolvePrayer() -> contentStore -> MDXRemote
```

## Pages

- No page has `getStaticProps`. `/[slug]` and `/czytania/[slug]` are automatic
  static shells: one HTML file each, valid for every slug, online or offline.
  Wait for `router.isReady`, then resolve the slug.
- Listing pages import their records from `src/generated/*.json`. No prayer text
  is ever in a page or a JS bundle.
- A slug is resolved against the active manifest, then the built-in one, then the
  server's. If the server cannot be asked, the page shows the offline notice.
- Unknown slug: the client replaces the URL with `/`, as the 404 page always
  did. The HTTP status is now 200 instead of 404 (accepted trade-off).
- The server and hydration render never contain date-dependent output.
- Every `next/link` uses `prefetch={false}`.

## Content

- 12 bundles: each season with files, `custom`, each `vol-N`. A slug's file is
  NFC-normalised. Generation is deterministic; the same input gives the same
  names and hashes.
- `resolvePrayer(slug, season, manifest)`: `custom`, then the season, else
  `missing-in-season` if another season has the slug, else `unknown`.
  `poniedzialek-2-w-ciagu-dnia` and `poniedziałek-2-w-ciagu-dnia` are two
  spellings of one office and are tried for each other.
- A missing seasonal text shows a notice. Another season's text is never
  substituted.

## Time

- One engine (`src/time`) owns the clock and `?date`. Everything else uses
  `useTemporalState()`.
- Effective date: no, empty or invalid `?date` means now, and from Saturday
  15:00 it is Sunday. A valid `?date` is that local date, never moved to Sunday.
- Plain date: the same without the Saturday rule. The day header and the
  calendar page use it.
- `null` state = not known yet (server, hydration): render nothing dated.
  `calendarDay === null` = the date is not in the calendar: season `ordinary`,
  no week, and the `copy.notToday` notice.
- Boundaries: local midnight, Saturday 15:00, and the WeeklyRotation switches
  (computed from its formula, so 01:00 during summer time). One timer, plus
  recalculation on visibilitychange, focus and pageshow, plus a slow safety
  check for clock and timezone changes.
- WeeklyRotation follows the real clock and ignores `?date`.

## Offline

- The **page** downloads content into Cache Storage, so it works under the old
  worker, the new worker or none. The service worker never touches `/content/*`
  and never reads the date.
- Caches: `rkk-app-<hash>` (shells, `_next/static`, fonts, icons, banners; not
  splash images), `rkk-content-s<schema>` (bundles), `rkk-meta` (active
  manifest).
- A text is read from the active manifest's set; a slug absent there is looked
  up in the manifest built into the app. A bundle that is neither stored nor on
  the server makes the store refetch `/content/manifest.json` and retry once.
- Preparation (under a Web Lock, 3 at a time): fetch the manifest with
  `no-store`, download only missing bundles, verify SHA-256, store, verify all,
  then switch the active manifest, then prune all but the previous set. Any
  failure leaves the active set untouched. A different schema is ignored.
- An open prayer is never swapped by an update; the new text shows on the next
  load of a prayer.

## Service worker

- Hand-written `src/sw/sw.js`, filled in by `scripts/generate-sw.js` after
  `next build`. Same URL (`/sw.js`) and scope as before.
- Navigations to known routes: cached shell first, then network. Unknown ones:
  network, then shell. Static assets: app cache first. `/content/*`, `/api/*`,
  `/sw.js` and other origins are not intercepted.
- Install caches the complete app or fails. If the schema changed and an older
  content set is active, install also downloads the new set.
- `skipWaiting` only when no `workbox-precache*` cache exists. Replacing the old
  next-pwa worker by force stalled for 5 minutes in tests; it must wait for the
  next cold start. Activation then deletes the legacy caches. Never delete
  caches the app does not own.
- Each page load sends `REPAIR`: the worker takes over a page that has none and
  stores missing app files again.
- The previous app cache is kept so open pages still find their chunks. The app
  never reloads itself.

## Interfaces

Types are in `src/content/types.ts`.

```ts
// src/content/resolve.ts
resolvePrayer(slug: string, season: SeasonType, m: ContentManifest): ContentResolution
resolveReading(slug: string, m: ContentManifest): ContentResolution

// src/time/index.ts
type TemporalState = Readonly<{
  explicitDate: string | null;   // valid ?date as yyyy-MM-dd
  plainDate: string;             // yyyy-MM-dd
  effectiveDate: string;         // yyyy-MM-dd
  isSundayEve: boolean;
  dayOfWeek: string;             // of effectiveDate, Polish
  calendarDay: CalendarDataType | null; // of effectiveDate
  season: SeasonType;            // 'ordinary' when calendarDay is null
  week: 1 | 2 | null;
  rotationIndex: number;         // WeeklyRotation period number
}>;                              // same reference while nothing changed
useTemporalState(): TemporalState | null
resolveTemporalState(nowMs: number, dateParam: string | null): TemporalState
getNextBoundary(nowMs: number): number

// src/offline/contentStore.ts
getManifest(): Promise<ContentManifest>        // active, else built-in
getBuiltInManifest(): ContentManifest
fetchManifest(): Promise<ContentManifest | null> // the server's; null if unreachable or other schema
loadEntry(bundle: string, slug: string): Promise<ContentEntry> // rejects if unavailable
prepareOffline(): Promise<'ready' | 'partial' | 'unsupported'>
```

## Where things live

| Concern                       | Files                                                          |
| ----------------------------- | -------------------------------------------------------------- |
| Content generation, listings  | `scripts/generate-content.js`                                  |
| Which text a URL shows        | `src/content/resolve.ts`, `components/layout/usePrayerText.ts` |
| Clock, `?date`, boundaries    | `src/time/`                                                    |
| Content downloads and updates | `src/offline/`                                                 |
| Service worker                | `src/sw/sw.js`, `scripts/generate-sw.js`                       |
| Calendar                      | `src/calendar/`                                                |
| Browser tests                 | `e2e/` (see its README)                                        |

How to add content or rules, and how to test them: `docs/MAINTENANCE.md`.
