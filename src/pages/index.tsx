/* eslint-disable @next/next/no-img-element */
import Layout from 'components/layout/Layout';
import { InfoForDayFacade } from 'components/layout/InfoForDayFacade';
import PrayersList from 'components/layout/PrayersList';
import type { SeasonPrayerListItem } from 'content/types';
import allPrayers from 'generated/home.json';
import { useTemporalState } from 'time';

const prayers = allPrayers as SeasonPrayerListItem[];

function isNiedzielaPalmowa(date: string | undefined) {
  return date === '2022-04-10' || date === '2024-03-24';
}

function isTriduum(date: string | undefined) {
  return (
    date === '2024-03-28' || date === '2024-03-29' || date === '2024-03-30'
  );
}

export default function Home() {
  const temporal = useTemporalState();

  // Everything below the title depends on the date, so it appears together.
  if (!temporal) return <Layout>{null}</Layout>;

  const { calendarDay, season } = temporal;

  return (
    <Layout showSettingsLink>
      <InfoForDayFacade />
      {isNiedzielaPalmowa(calendarDay?.date) && (
        <img
          src="/banners/palm-sunday.jpg"
          className="mt-6"
          alt="Niedziela Palmowa"
        />
      )}
      {isTriduum(calendarDay?.date) && (
        <img
          src="/banners/triduum.jpg"
          className="mt-6"
          alt="Triduum Paschalne"
        />
      )}
      <PrayersList
        prayers={prayers.filter(prayer => prayer.season === season)}
      />
    </Layout>
  );
}
