import SeasonPrayersGroup from './SeasonPrayersGroup';
import { groupByKey } from 'utils/array';
import type { SeasonPrayerListItem } from 'content/types';

type PropsType = Readonly<{
  prayers: readonly SeasonPrayerListItem[];
  title: string;
  isCurrentWeek: boolean;
}>;

export default function PrayersInWeek({
  prayers,
  isCurrentWeek,
  title,
}: PropsType) {
  const prayersGrouppedByDay = groupByKey(prayers, 'day');

  return (
    <>
      <h3 className="font-semibold text-lg my-4">{title}</h3>
      {Object.entries(prayersGrouppedByDay).map(prayersFromDay => (
        <SeasonPrayersGroup
          key={prayersFromDay[0]}
          prayers={prayersFromDay}
          isCurrentWeek={isCurrentWeek}
        />
      ))}
    </>
  );
}
