// What should exist: the documents under src/data and the calendar of a running build.
const fs = require('fs');
const path = require('path');
const { SOURCE } = require('./env');

const nfc = text => text.normalize('NFC');
const ALIASES = ['poniedzialek-2-w-ciagu-dnia', 'poniedziałek-2-w-ciagu-dnia'];

function catalogue(data) {
  const walk = directory =>
    fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
      const full = path.join(directory, entry.name);
      return entry.isDirectory()
        ? walk(full)
        : /\.mdx?$/.test(entry.name)
          ? [full]
          : [];
    });
  /** slug -> file, relative to src/data. */
  const index = folder =>
    new Map(
      walk(path.join(data, folder)).map(file => [
        nfc(path.basename(file).replace(/\.mdx?$/, '')),
        path.relative(data, file),
      ]),
    );

  const SEASONS = fs
    .readdirSync(data)
    .filter(name => !['custom', 'readings'].includes(name));
  const seasonal = Object.fromEntries(
    SEASONS.map(season => [season, index(season)]),
  );
  const custom = index('custom');
  const readings = index('readings');
  const seasonalSlugs = [
    ...new Set(SEASONS.flatMap(season => [...seasonal[season].keys()])),
  ].sort();
  const prayerSlugs = [
    ...new Set([...custom.keys(), ...seasonalSlugs, ...ALIASES]),
  ].sort();

  /** The file behind a prayer URL in a season, or null if the season lacks it. */
  function prayerFile(slug, season) {
    const spellings = ALIASES.includes(nfc(slug))
      ? [nfc(slug), ...ALIASES]
      : [nfc(slug)];
    for (const source of [custom, seasonal[season]]) {
      const found = spellings.find(spelling => source?.has(spelling));
      if (found) return source.get(found);
    }
    return null;
  }

  return {
    directory: data,
    SEASONS,
    seasonal,
    custom,
    readings,
    seasonalSlugs,
    prayerSlugs,
    prayerFile,
  };
}

let calendarDays;
async function calendar(base) {
  if (!calendarDays)
    calendarDays = await (await fetch(`${base}/api/config`)).json();
  return calendarDays;
}

const weekday = date => new Date(`${date}T12:00:00`).getDay();

/** A Tuesday of the season, the closest to 22 December 2026, or null. */
async function seasonInstant(base, season) {
  const origin = Date.parse('2026-12-22');
  const days = (await calendar(base))
    .filter(day => day.season === season && weekday(day.date) === 2)
    .sort(
      (a, b) =>
        Math.abs(Date.parse(a.date) - origin) -
        Math.abs(Date.parse(b.date) - origin),
    );
  return days.length ? `${days[0].date}T10:00:00` : null;
}

/** Days the calendar does not cover: the one after its end, and its first gap. */
async function uncoveredDates(base) {
  const known = (await calendar(base)).map(day => day.date).sort();
  const next = date =>
    new Date(Date.parse(`${date}T12:00:00Z`) + 86_400_000)
      .toISOString()
      .slice(0, 10);
  const gap = known
    .map(next)
    .find(date => !known.includes(date) && date < known.at(-1));
  return [next(known.at(-1)), ...(gap ? [gap] : [])];
}

module.exports = {
  ...catalogue(path.join(SOURCE, 'src/data')),
  catalogue,
  calendar,
  seasonInstant,
  uncoveredDates,
};
