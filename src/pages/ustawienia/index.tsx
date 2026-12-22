import Layout from 'components/layout/Layout';
import { InfoForDayFacade } from 'components/layout/InfoForDayFacade';
import SettingsPageFacade from 'components/settings/SettingsPageFacade';
import { copy } from 'consts/copy';
import { useTemporalState } from 'time';

export default function SettingsIndex() {
  const temporal = useTemporalState();

  return (
    <Layout title={copy.settings.headline}>
      <InfoForDayFacade />
      {/* Unseen until the day's header is there, so that it does not jump. It
          must mount with Layout: both read and write the stored settings. */}
      <div className={temporal ? undefined : 'invisible'}>
        <SettingsPageFacade />
      </div>
    </Layout>
  );
}
