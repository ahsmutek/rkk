import { DateTime } from 'luxon';
import { calendar } from 'calendar/calendar';
import type { CalendarDayType } from 'calendar/calendar';

export type CalendarDataType = Readonly<
  {
    prettyDate: string;
    dayOfWeek: string;
  } & CalendarDayType
>;

const calendarByDate = new Map(calendar.map(item => [item.date, item]));
const calendarDays = new Map<string, CalendarDataType>();

export const firstCalendarDate = calendar[0].date;
export const lastCalendarDate = calendar[calendar.length - 1].date;

// Formatted in UTC: the text depends only on the date, and luxon's cached
// system-zone formatters would survive a device timezone change.
const fromISODate = (isoDate: string) =>
  DateTime.fromISO(isoDate, { zone: 'utc' }).setLocale('pl');

export const getDayOfWeek = (isoDate: string) =>
  fromISODate(isoDate).toLocaleString({ weekday: 'long' });

export const getPrettyDate = (isoDate: string) =>
  fromISODate(isoDate).toLocaleString(DateTime.DATE_HUGE);

/** Returns the same object for the same date, or null without calendar data. */
export const getCalendarDay = (isoDate: string): CalendarDataType | null => {
  const item = calendarByDate.get(isoDate);
  if (!item) return null;

  if (!calendarDays.has(isoDate)) {
    calendarDays.set(isoDate, {
      ...item,
      prettyDate: getPrettyDate(isoDate),
      dayOfWeek: getDayOfWeek(isoDate),
    });
  }

  return calendarDays.get(isoDate);
};
