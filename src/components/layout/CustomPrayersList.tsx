import { CustomPrayersGroup } from 'components/layout/CustomPrayersGroup';
import { groupByKey } from 'utils/array';
import { copy } from 'consts/copy';
import type { CustomPrayerListItem } from 'content/types';

type PropsType = Readonly<{
  prayers: readonly CustomPrayerListItem[];
}>;

export function CustomPrayersList({ prayers }: PropsType) {
  const prayersGrouppedByTitle = groupByKey(prayers, 'title');
  return (
    <>
      <h3 className="font-semibold text-lg mb-4 mt-6 md:mt-8">
        {copy.customPrayerHeadline}
      </h3>
      {Object.entries(prayersGrouppedByTitle).map(prayersFromOcasion => (
        <CustomPrayersGroup
          key={prayersFromOcasion[0]}
          prayers={prayersFromOcasion}
        />
      ))}
    </>
  );
}
