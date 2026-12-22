import { DateTime } from 'luxon';
import type { SeasonType } from 'calendar/calendar';
import { getCalendarDay, getDayOfWeek } from 'utils/date';
import type { CalendarDataType } from 'utils/date';

export type TemporalState = Readonly<{
  /** Valid ?date as yyyy-MM-dd. */
  explicitDate: string | null;
  /** The day itself, without the Saturday evening rule. */
  plainDate: string;
  /** The liturgical day: Sunday from Saturday 15:00, unless ?date is given. */
  effectiveDate: string;
  isSundayEve: boolean;
  /** Polish weekday of effectiveDate. */
  dayOfWeek: string;
  /** Calendar entry of effectiveDate; null when the calendar has no such day. */
  calendarDay: CalendarDataType | null;
  season: SeasonType;
  week: 1 | 2 | null;
  /** WeeklyRotation period; follows the real clock and ignores ?date. */
  rotationIndex: number;
}>;

const SATURDAY = 6;
const SUNDAY_EVE_HOUR = 15;
const DAY_MS = 24 * 60 * 60 * 1000;
const ROTATION_DAYS = 14;

// "16:00" is valid ISO but names no date, so it does not select one.
const TIME_ONLY = /^(T|\d\d(\D|$))/;

const parseDateParam = (dateParam: string | null): string | null => {
  if (!dateParam || TIME_ONLY.test(dateParam)) return null;

  const date = DateTime.fromISO(dateParam);
  return date.isValid ? date.toFormat('yyyy-LL-dd') : null;
};

// Counts 24-hour blocks, so during summer time a period starts at 01:00.
const getRotation = (now: DateTime) => {
  const yearStartMs = now.startOf('year').toMillis();
  const days = Math.floor((now.toMillis() - yearStartMs) / DAY_MS);

  return { yearStartMs, index: Math.ceil(days / ROTATION_DAYS) };
};

export const resolveTemporalState = (
  nowMs: number,
  dateParam: string | null,
): TemporalState => {
  const now = DateTime.fromMillis(nowMs);
  const explicitDate = parseDateParam(dateParam);
  const isSundayEve =
    !explicitDate && now.weekday === SATURDAY && now.hour >= SUNDAY_EVE_HOUR;

  const plainDate = explicitDate ?? now.toFormat('yyyy-LL-dd');
  const effectiveDate = isSundayEve
    ? now.plus({ days: 1 }).toFormat('yyyy-LL-dd')
    : plainDate;
  const calendarDay = getCalendarDay(effectiveDate);

  return {
    explicitDate,
    plainDate,
    effectiveDate,
    isSundayEve,
    dayOfWeek: getDayOfWeek(effectiveDate),
    calendarDay,
    season: calendarDay?.season ?? 'ordinary',
    week: calendarDay?.week ?? null,
    rotationIndex: getRotation(now).index,
  };
};

/** The next instant at which resolveTemporalState may return something else. */
export const getNextBoundary = (nowMs: number): number => {
  const now = DateTime.fromMillis(nowMs);
  const { yearStartMs, index } = getRotation(now);

  const boundaries = [
    now.plus({ days: 1 }).startOf('day').toMillis(),
    yearStartMs + (index * ROTATION_DAYS + 1) * DAY_MS,
  ];
  if (now.weekday === SATURDAY && now.hour < SUNDAY_EVE_HOUR) {
    boundaries.push(
      now.startOf('day').set({ hour: SUNDAY_EVE_HOUR }).toMillis(),
    );
  }

  return Math.min(...boundaries);
};
