import React from 'react';
import { DateTime } from 'luxon';
import Calendar from 'react-calendar';
import { InfoForDay } from './InfoForDay';
import { usePickedDay, useTemporalState } from 'time';
import type { TemporalState } from 'time';
import { firstCalendarDate, lastCalendarDate } from 'utils/date';
import 'react-calendar/dist/Calendar.css';

const toLocalDate = (day: string) => DateTime.fromISO(day).toJSDate();

function CalendarForPickedDay({ temporal }: { temporal: TemporalState }) {
  const { day, isPicked, pickDay } = usePickedDay(temporal);
  const isInCalendar = day >= firstCalendarDate && day <= lastCalendarDate;
  const isSelected = (isPicked || temporal.explicitDate) && isInCalendar;

  return (
    <div className="space-y-4">
      <Calendar
        key={temporal.plainDate}
        value={isSelected ? toLocalDate(day) : null}
        onChange={(date: Date) =>
          pickDay(DateTime.fromJSDate(date).toFormat('yyyy-LL-dd'))
        }
        minDate={toLocalDate(firstCalendarDate)}
        maxDate={toLocalDate(lastCalendarDate)}
        className="calendar"
      />
      <InfoForDay day={day} />
    </div>
  );
}

export function CalendarFacade() {
  const temporal = useTemporalState();

  return temporal && <CalendarForPickedDay temporal={temporal} />;
}
