import { useState } from 'react';
import type { TemporalState } from './temporalState';

/**
 * The day shown by the header or the calendar page: plainDate, unless the user
 * picked another day. A pick lasts until plainDate or ?date changes, so an app
 * resumed days later shows the current day.
 */
export const usePickedDay = ({ plainDate, explicitDate }: TemporalState) => {
  const [picked, setPicked] = useState({ day: null, plainDate, explicitDate });
  const isCurrent =
    picked.plainDate === plainDate && picked.explicitDate === explicitDate;
  const pickedDay = isCurrent ? picked.day : null;

  const pickDay = (day: string) =>
    setPicked({
      day: day === plainDate ? null : day,
      plainDate,
      explicitDate,
    });

  return { day: pickedDay ?? plainDate, isPicked: pickedDay !== null, pickDay };
};
