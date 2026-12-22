// Visits public prayer and reading URLs by client navigation, season by season.
const data = require('./data');
const { linesOf, titleOf, plain } = require('./text');
const { push, setVisibility, until, prayerText } = require('./browser');
const { NOW } = require('./env');

const prayerUrl = slug => `/${encodeURIComponent(slug)}`;
const readingUrl = slug => `/czytania/${encodeURIComponent(slug)}`;
const MISSING = 'W tym okresie liturgicznym nie ma tekstu tej modlitwy.';

/** Every URL in every season: [{ season, now, items: [{ url, file }] }]. */
async function plan(base, documents = data) {
  const groups = [];
  for (const season of documents.SEASONS) {
    const now = await data.seasonInstant(base, season);
    if (!now) continue;
    const items = documents.seasonalSlugs.map(slug => ({
      url: prayerUrl(slug),
      file: documents.prayerFile(slug, season),
    }));
    groups.push({ season, now, items });
  }
  groups.push({
    season: 'custom and readings',
    now: NOW,
    items: [
      ...[...documents.custom].map(([slug, file]) => ({
        url: prayerUrl(slug),
        file,
      })),
      ...[...documents.readings].map(([slug, file]) => ({
        url: readingUrl(slug),
        file,
      })),
    ],
  });
  return groups;
}

/**
 * `page` must already show the application and have a page clock installed.
 * `verify(page, item, group)` throws if the open page is not what it should be.
 */
async function sweep(page, groups, verify) {
  const failures = [];
  let visited = 0;
  for (const group of groups) {
    await push(page, '/');
    await page.clock.setSystemTime(new Date(group.now));
    await setVisibility(page, 'visible');
    for (const item of group.items) {
      await push(page, item.url);
      visited += 1;
      try {
        await verify(page, item, group);
      } catch (error) {
        failures.push(error.message);
        if (failures.length >= 10) return { visited, failures };
      }
    }
  }
  return { visited, failures };
}

/** The open page shows this source file: its title and every unconditional line. */
async function expectDocument(page, file, label) {
  // Some headings are set in capitals, which innerText reports.
  const lower = text => text.toLocaleLowerCase('pl');
  const lines = linesOf(file);
  const title = titleOf(file);
  let absent;
  await until(
    async () => {
      const shown = lower(plain(await prayerText(page)));
      absent = lines.filter(line => !shown.includes(lower(line)));
      return absent.length === 0 && (!title || (await page.title()) === title);
    },
    { timeout: 5_000, what: label },
  ).catch(async () => {
    throw new Error(
      absent?.length
        ? `${label}: ${file}: ${absent.length} of ${
            lines.length
          } lines not shown, first ${JSON.stringify(absent[0])}`
        : `${label}: ${file}: title is ${JSON.stringify(
            await page.title(),
          )}, not ${JSON.stringify(title)}`,
    );
  });
}

/** For `sweep`: the source file's text, or the notice where the season lacks it. */
const fromSources = async (page, { url, file }, { season }) => {
  if (file) await expectDocument(page, file, `${season} ${url}`);
  else
    await until(async () => (await prayerText(page)).includes(MISSING), {
      timeout: 5_000,
      what: `${season} ${url}: missing notice`,
    });
};

module.exports = {
  plan,
  sweep,
  expectDocument,
  fromSources,
  prayerUrl,
  readingUrl,
  MISSING,
};
