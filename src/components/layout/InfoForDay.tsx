import { ExtendedInfo } from './ExtendedInfo';
import { copy } from 'consts/copy';
import { getCalendarDay, getPrettyDate } from 'utils/date';
import { makeStartCase } from 'utils/text';

export function InfoForDay({
  day,
  controls,
}: {
  day: string;
  controls?: React.ReactNode;
}) {
  const data = getCalendarDay(day);

  return (
    <>
      <div className="font-light text-sm  justify-between items-center">
        <div>
          <div className="flex w-full justify-between">
            <div className="font-medium">
              {makeStartCase(getPrettyDate(day))}
            </div>
            {controls}
          </div>
          {data?.holidays?.map(holiday => (
            <div className="font-bold" key={holiday}>
              {holiday.toUpperCase()}
            </div>
          ))}
        </div>
      </div>
      {data ? <ExtendedInfo data={data} /> : <div>{copy.notToday}</div>}
    </>
  );
}
