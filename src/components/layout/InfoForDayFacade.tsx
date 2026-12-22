import { DateTime } from 'luxon';
import { InfoForDay } from './InfoForDay';
import { ChangeDateButton } from './ChangeDateButton';
import { usePickedDay, useTemporalState } from 'time';
import type { TemporalState } from 'time';
import { firstCalendarDate, lastCalendarDate } from 'utils/date';

const shiftDay = (day: string, days: number) =>
  DateTime.fromISO(day, { zone: 'utc' }).plus({ days }).toFormat('yyyy-LL-dd');

function InfoForPickedDay({ temporal }: { temporal: TemporalState }) {
  const { day, pickDay } = usePickedDay(temporal);

  // The starting day stays reachable even when the calendar does not cover it.
  const hasPrevious = day > firstCalendarDate || day > temporal.plainDate;
  const hasNext = day < lastCalendarDate || day < temporal.plainDate;

  return (
    <div>
      <InfoForDay
        day={day}
        controls={
          <div>
            <ChangeDateButton
              type="prev"
              disabled={!hasPrevious}
              onClick={() => pickDay(shiftDay(day, -1))}
            />
            <ChangeDateButton
              type="next"
              disabled={!hasNext}
              onClick={() => pickDay(shiftDay(day, 1))}
            />
          </div>
        }
      />
    </div>
  );
}

export function InfoForDayFacade() {
  const temporal = useTemporalState();

  return temporal && <InfoForPickedDay temporal={temporal} />;
}
