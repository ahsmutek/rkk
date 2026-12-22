import Layout from 'components/layout/Layout';
import { InfoForDayFacade } from 'components/layout/InfoForDayFacade';
import { ReadingsList } from 'components/layout/ReadingsList';
import type { ReadingListItem } from 'content/types';
import readings from 'generated/readings.json';
import { useTemporalState } from 'time';

export default function ReadingsIndex() {
  // The day's header comes first, so the rest waits for it instead of jumping.
  if (!useTemporalState()) return <Layout>{null}</Layout>;

  return (
    <Layout>
      <InfoForDayFacade />
      <ReadingsList readings={readings as ReadingListItem[]} />
    </Layout>
  );
}
