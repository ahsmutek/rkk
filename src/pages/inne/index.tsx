import Layout from 'components/layout/Layout';
import { InfoForDayFacade } from 'components/layout/InfoForDayFacade';
import { CustomPrayersList } from 'components/layout/CustomPrayersList';
import type { CustomPrayerListItem } from 'content/types';
import prayers from 'generated/custom.json';
import { useTemporalState } from 'time';

export default function CustomPrayersIndex() {
  // The day's header comes first, so the rest waits for it instead of jumping.
  if (!useTemporalState()) return <Layout>{null}</Layout>;

  return (
    <Layout showSettingsLink>
      <InfoForDayFacade />
      <CustomPrayersList prayers={prayers as CustomPrayerListItem[]} />
    </Layout>
  );
}
