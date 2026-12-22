import { DateTime, Settings } from 'luxon';
import golden from './__fixtures__/golden.json';
import { getNextBoundary, resolveTemporalState } from './temporalState';
import { getCalendarDay } from 'utils/date';

const at = (iso: string) => DateTime.fromISO(iso).toMillis();
const resolve = (iso: string, dateParam: string = null) =>
  resolveTemporalState(at(iso), dateParam);
const nextBoundary = (iso: string) =>
  DateTime.fromMillis(getNextBoundary(at(iso))).toFormat("yyyy-LL-dd'T'HH:mm");

beforeEach(() => {
  Settings.defaultZone = golden.timezone;
});

afterEach(() => {
  Settings.defaultZone = 'system';
});

describe('golden table recorded from the previous implementation', () => {
  // The previous code answered these three inconsistently: the list used one
  // day, the current-day dot and the prayer components another (decision T1).
  const deliberateChanges = {
    '?date Saturday T16:00 (dot/list split)': '2026-11-28',
    '?date garbage on Saturday eve (split)': '2026-11-29',
    '?date impossible day on Saturday eve': '2026-11-29',
  };

  it('contains every recorded case', () => {
    const notes = golden.cases.map(({ note }) => note);

    expect(notes).toHaveLength(54);
    expect(notes).toEqual(
      expect.arrayContaining(Object.keys(deliberateChanges)),
    );
  });

  it.each(
    golden.cases
      .filter(({ note }) => !(note in deliberateChanges))
      .map(item => [item.note, item] as const),
  )('%s', (_, { epochMs, dateParam, selected, calendar, ...recorded }) => {
    const state = resolveTemporalState(epochMs, dateParam);
    const { calendarDay } = state;

    expect(state.effectiveDate).toBe(selected.isoDate);
    expect(state.dayOfWeek).toBe(selected.dayOfWeek);
    expect(state.isSundayEve).toBe(selected.isSundayEve);
    expect(state.season).toBe(recorded.listSeason);
    expect(state.season).toBe(recorded.getCurrentSeason);
    expect(state.week).toBe(calendar?.week ?? null);
    expect(
      calendarDay && {
        date: calendarDay.date,
        season: calendarDay.season,
        week: calendarDay.week,
        dayOfWeek: calendarDay.dayOfWeek,
      },
    ).toEqual(calendar);
    if (calendarDay) {
      expect(calendarDay.prettyDate).toBe(selected.prettyDate);
    }
    expect(getCalendarDay(state.plainDate)?.date).toBe(recorded.header?.date);
  });

  it.each(Object.entries(deliberateChanges))(
    '%s now resolves to %s everywhere',
    (note, effectiveDate) => {
      const { epochMs, dateParam } = golden.cases.find(
        item => item.note === note,
      );
      const state = resolveTemporalState(epochMs, dateParam);

      expect(state.effectiveDate).toBe(effectiveDate);
      expect(state.calendarDay.date).toBe(effectiveDate);
    },
  );
});

describe('resolveTemporalState()', () => {
  it.each([
    ['a weekday', '2021-09-07T00:00', '2021-09-07', 'wtorek', false],
    ['early Saturday', '2021-09-04T09:00', '2021-09-04', 'sobota', false],
    ['Saturday evening', '2021-09-04T18:00', '2021-09-05', 'niedziela', true],
  ])(
    'resolves the day on %s',
    (_, now, effectiveDate, dayOfWeek, isSundayEve) => {
      expect(resolve(now)).toMatchObject({
        effectiveDate,
        dayOfWeek,
        isSundayEve,
      });
    },
  );

  it.each([
    ['2021-09-07T00:00', 'ordinary'],
    ['2021-12-03T00:00', 'advent'],
  ])('resolves the season on %s', (now, season) => {
    expect(resolve(now).season).toBe(season);
  });

  it('moves only the effective date on Saturday evening', () => {
    expect(resolve('2026-11-28T15:00')).toMatchObject({
      explicitDate: null,
      plainDate: '2026-11-28',
      effectiveDate: '2026-11-29',
      season: 'advent',
    });
  });

  it('ignores a ?date that holds only a time', () => {
    expect(resolve('2026-11-28T16:00', '16:00')).toMatchObject({
      explicitDate: null,
      effectiveDate: '2026-11-29',
    });
  });

  it('keeps ?date whatever the clock says, except for the rotation', () => {
    const before = resolve('2026-04-10T00:59:59', '2026-02-18');
    const after = resolve('2026-04-10T01:00', '2026-02-18');

    expect(before.explicitDate).toBe('2026-02-18');
    expect(after).toEqual({
      ...before,
      rotationIndex: before.rotationIndex + 1,
    });
  });
});

describe('getNextBoundary()', () => {
  it.each([
    ['midnight on a weekday', '2026-12-22T09:00', '2026-12-23T00:00'],
    ['midnight at midnight', '2026-12-22T00:00', '2026-12-23T00:00'],
    ['Saturday 15:00', '2026-09-05T14:59:59', '2026-09-05T15:00'],
    ['midnight from Saturday 15:00', '2026-09-05T15:00', '2026-09-06T00:00'],
    ['rotation at 01:00 in summer', '2026-04-10T00:00', '2026-04-10T01:00'],
    [
      'rotation with midnight in winter',
      '2026-11-05T12:00',
      '2026-11-06T00:00',
    ],
    ['the 23-hour day', '2026-03-29T00:00', '2026-03-30T00:00'],
    ['the 25-hour day', '2026-10-25T00:00', '2026-10-26T00:00'],
    ['the new year', '2026-12-31T23:59:59', '2027-01-01T00:00'],
  ])('finds %s', (_, now, expected) => {
    expect(nextBoundary(now)).toBe(expected);
  });

  it.each([
    [
      'midnight',
      '2026-12-25T00:00',
      'effectiveDate',
      '2026-12-24',
      '2026-12-25',
    ],
    ['Saturday 15:00', '2026-11-28T15:00', 'season', 'ordinary', 'advent'],
    ['a summer rotation', '2026-04-10T01:00', 'rotationIndex', 7, 8],
    ['a winter rotation', '2026-11-06T00:00', 'rotationIndex', 22, 23],
    ['1 January', '2027-01-01T00:00', 'rotationIndex', 26, 0],
    ['2 January', '2027-01-02T00:00', 'rotationIndex', 0, 1],
    [
      'the start of summer time',
      '2026-03-29T00:00',
      'plainDate',
      '2026-03-28',
      '2026-03-29',
    ],
    [
      'the end of summer time',
      '2026-10-26T00:00',
      'plainDate',
      '2026-10-25',
      '2026-10-26',
    ],
  ])('changes the state exactly at %s', (_, iso, key, before, after) => {
    const boundary = at(iso);
    const value = (ms: number) => resolveTemporalState(ms, null)[key];

    expect(getNextBoundary(boundary - 1000)).toBe(boundary);
    expect(value(boundary - 1000)).toBe(before);
    expect(value(boundary - 1)).toBe(before);
    expect(value(boundary)).toBe(after);
    expect(value(boundary + 1000)).toBe(after);
  });

  it('never skips a change', () => {
    const HOUR = 60 * 60 * 1000;
    const end = at('2027-01-20T00:00');
    let boundary = 0;
    let previous: string;

    for (let now = at('2026-01-01T00:00'); now < end; now += HOUR / 2) {
      const current = JSON.stringify(resolveTemporalState(now, null));
      if (now < boundary) expect(current).toBe(previous);
      else boundary = getNextBoundary(now);
      expect(boundary).toBeGreaterThan(now);
      previous = current;
    }
  });
});

it('rotates exactly like the original WeeklyRotation in the device zone', () => {
  Settings.defaultZone = 'system';
  const original = (ms: number) => {
    const currentDate = new Date(ms);
    const yearStartDate = new Date(currentDate.getFullYear(), 0, 1);
    const days = Math.floor(
      (currentDate.getTime() - yearStartDate.getTime()) / (24 * 60 * 60 * 1000),
    );
    return Math.ceil(days / 14);
  };

  const end = Date.UTC(2028, 0, 5);
  for (let ms = Date.UTC(2025, 11, 30); ms < end; ms += 60 * 60 * 1000) {
    if (resolveTemporalState(ms, null).rotationIndex !== original(ms)) {
      throw new Error(`differs at ${new Date(ms).toISOString()}`);
    }
  }
});
