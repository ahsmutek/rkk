# Maintenance

`npm run dev` and `npm run build` generate the content first; there is no
manual step. Deploying the commit is enough: installed apps download only the
bundles that changed. See `ARCHITECTURE.md` for how it works.

## Add a custom prayer

Add `src/data/custom/<slug>.mdx`. Its URL is `/<slug>` and it appears on
`/inne`. Frontmatter: `title` groups entries, `type` is the link text (see
`PRAYER_TYPES` in `scripts/generate-content.js`), `date: 'yyyy-MM-dd'` and
`recurring: true` are optional. A custom prayer wins over a seasonal one with
the same slug.

## Add a seasonal variant

Add `src/data/<season>/<slug>.mdx` with `title`, `type`, `day`, `week` and
`season`. Use the slug the other seasons use: the URL is shared, and the app
picks the file of the current season. Where a season has no file, the page says
so. A new season directory must also be added to `ALL_SEASONS` in
`src/calendar/calendar.ts` and `SEASONS` in `scripts/generate-content.js`.

## Add a reading

Add `src/data/readings/vol-N/<slug>.mdx` with `title`, `season` and `page`
(a number, which sets the order). Slugs must be unique across volumes. A new
`vol-N` directory is picked up by itself.

## Add or change an MDX component

Export it from `src/components/prayers/index.ts`. The build stops at a
component that is not in `COMPONENTS` in `scripts/generate-content.js`; add it
there and bump `SCHEMA` in that file and `CONTENT_SCHEMA` in
`src/content/types.ts`. Without the bump, apps that have not updated yet would
silently leave that part out. Also bump both when an existing component changes
so that new texts no longer work with its old version; the build cannot detect
that case.

## Add a calendar year

1. Add `src/calendar/<year>/<year>-01.ts` to `-12.ts` and an `index.ts`, like
   the previous year.
2. Import it and add it to `calendar` in `src/calendar/calendar.ts`, in order.

Days without an entry show the `notToday` notice and ordinary-time texts.
Link slugs in the calendar are not checked by the build: open them once.

## Add a time-dependent rule

- Depends on the day, season or week: read `useTemporalState()` in the
  component, or `calendar` in MDX. It updates by itself.
- Switches at a new time of day: add the rule to `resolveTemporalState` **and**
  its instant to `getNextBoundary`, both in `src/time/temporalState.ts`, and
  test one second before, at and after it.
- Never call `new Date()` or `DateTime.now()` in a component: it would not
  update on an open page and would break static rendering.

## Test offline use locally

1. `npm run build && npm start`, then open http://localhost:3000. The service
   worker does not run under `npm run dev`.
2. In DevTools > Application > Cache Storage, wait for `rkk-meta` to contain
   `/__rkk/content-s1` (the number is the schema): the prayer book is complete.
3. Network > Offline, then open a prayer you have never visited, or restart the
   browser.

To test an update, change a prayer, build and start again, and reload: only its
bundle is downloaded. The new text shows the next time a prayer is opened.

## Test scheduled changes locally

- Another day: add `?date=2026-04-05` to any URL.
- A live change: set the system clock shortly before a boundary (Saturday
  15:00, midnight), open a prayer and wait. An open page also notices a changed
  clock within a minute.
- Automated: `npx jest src/time`, and `npm run test:e2e` in a real browser.
