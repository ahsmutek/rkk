/** @jest-environment jsdom */
// The `calendar` expressions inside the prayers themselves, rendered from the
// generated bundles (`npm run generate`).
import fs from 'fs';
import path from 'path';
import Router from 'next/router';
import { RouterContext } from 'next/dist/shared/lib/router-context.shared-runtime';
import { act, render } from '@testing-library/react';
import { DateTime, Settings } from 'luxon';
import PrayerPage from 'components/layout/PrayerPage';
import type { ContentBundle, ContentManifest } from 'content/types';
import { getCalendarDay } from 'utils/date';

const mockReadPublic = (url: string) =>
  JSON.parse(fs.readFileSync(path.join(process.cwd(), 'public', url), 'utf8'));

jest.mock('offline/contentStore', () => {
  const manifest = (): ContentManifest =>
    mockReadPublic('/content/manifest.json');

  return {
    getManifest: async () => manifest(),
    getBuiltInManifest: manifest,
    fetchManifest: async () => manifest(),
    loadEntry: async (name: string, slug: string) => {
      const bundle: ContentBundle = mockReadPublic(
        manifest().bundles[name].url,
      );
      return bundle.entries[slug];
    },
  };
});
// Jest cannot load the logo that Layout imports.
jest.mock('components/layout/Layout', () => ({
  __esModule: true,
  default: ({ children }) => <main>{children}</main>,
}));
jest.mock('utils/useWakeLock', () => ({ useWakeLock: jest.fn() }));

const normalise = (value: string) => value.replace(/\s+/g, ' ');

const open = async (slug: string, date: string) => {
  Router.events.emit('beforeHistoryChange', `/${slug}?date=${date}`, {});
  render(
    <RouterContext.Provider
      value={{ isReady: true, query: { slug }, replace: jest.fn() } as never}
    >
      <PrayerPage kind="prayer" />
    </RouterContext.Provider>,
  );
  await act(async () => undefined);

  const text = normalise(document.body.textContent);
  expect(text).toContain('Boże, wejrzyj ku wspomożeniu memu.');
  return text;
};

const ORDINARY_DAY = '2026-03-05'; // the calendar has no overrides here

beforeEach(() => {
  jest.useFakeTimers();
  Settings.defaultZone = 'Europe/Warsaw';
  jest.setSystemTime(DateTime.fromISO('2026-12-22T09:00').toMillis());
  // One of the prayers logs its calendar.
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  Settings.defaultZone = 'system';
});

describe('intercessions and prayer of the octaves', () => {
  const EASTER = ['2022-04-20', '2022-04-19', '2026-04-08'];
  const PENTECOST = ['2022-06-08', '2022-06-09', '2026-05-27'];

  describe.each([
    {
      slug: 'oktawa-paschalna-jutrznia',
      dates: EASTER,
      first: [
        'Oświeć nas, Panie, światłością Chrystusa zmartwychwstałego!',
        'Boże zawsze miłosierny, Ty przez doroczne święta paschalne',
      ],
      second: [
        'Udziel nam łaski Twego zmartwychwstania!',
        'Ty przez misterium paschalne pojednałeś ludzkość ze sobą',
      ],
    },
    {
      slug: 'oktawa-paschalna-nieszpory',
      dates: EASTER,
      first: [
        'Wysłuchaj nas, Panie, któryś powstał z martwych!',
        'Boże, Ty przez paschę Chrystusa dałeś swojemu ludowi zbawienie',
      ],
      second: [
        'Wysłuchaj nas, Panie, żyjący na wieki!',
        'Boże, Ty zjednoczyłeś różne narody',
      ],
    },
    {
      slug: 'oktawa-zeslania-jutrznia',
      dates: PENTECOST,
      first: [
        'Z pełną ufnością błagajmy Boga, który gromadzi Kościół',
        'Dobry Boże, spraw by Twój Kościół zawsze był ludem świętym',
      ],
      second: [
        'Zjednocz i uświęć swój lud, o Panie.',
        'spraw niech zajaśnieje nad nami blask Twojej chwały',
      ],
    },
    {
      slug: 'oktawa-zeslania-nieszpory',
      dates: PENTECOST,
      first: [
        'Ducha Świętego ześlij na Twój Kościół!',
        'Prosimy Cię, Boże, spełnij swoją obietnicę',
      ],
      second: [
        'przyjdź do nas, Duchu Święty!',
        'Boże, Ty przywróciłeś młodość ducha Twoim wiernym',
      ],
    },
  ])('$slug', ({ slug, dates, first, second }) => {
    it.each([
      [1, dates[0], first, second],
      [2, dates[1], second, first],
      [undefined, dates[2], second, first],
    ])('with variant %s on %s', async (variant, date, shown, hidden) => {
      expect(getCalendarDay(date).variant).toBe(variant);

      const text = await open(slug, date);

      shown.forEach(part => expect(text).toContain(part));
      hidden.forEach(part => expect(text).not.toContain(part));
    });
  });
});

describe('reading of the day', () => {
  it.each([
    ['narodzenie-panskie-jutrznia', 'lauds', '2026-12-27', 'Hbr 1, 1-2'],
    ['narodzenie-panskie-nieszpory', 'vespers', '2026-12-27', '1 J 1, 1-3'],
    ['epifania-jutrznia', 'lauds', '2026-01-07', 'Iz 52, 7-10'],
    ['epifania-nieszpory', 'vespers', '2026-01-07', 'Tt 3, 4-5'],
    ['oktawa-paschalna-jutrznia', 'lauds', '2026-04-08', 'Rz 10, 8b-10'],
    ['oktawa-paschalna-nieszpory', 'vespers', '2026-04-08', 'Hbr 10, 12-14'],
    ['oktawa-zeslania-jutrznia', 'lauds', '2026-05-27', 'Rz 8, 14-16'],
    ['oktawa-zeslania-nieszpory', 'vespers', '2026-05-27', 'Dz 2,2-4'],
  ])(
    '%s takes the %s of %s from the calendar',
    async (slug, office, date, ownSigla) => {
      const { sigla, passage } = getCalendarDay(date)[office];

      const text = await open(slug, date);

      expect(text).toContain(sigla);
      expect(text).toContain(normalise(passage));
      expect(text).not.toContain(ownSigla);
    },
  );

  it.each([
    ['narodzenie-panskie-jutrznia', 'Hbr 1, 1-2', 'Wielokrotnie i na różne'],
    ['narodzenie-panskie-nieszpory', '1 J 1, 1-3', 'To wam oznajmiamy'],
    ['epifania-jutrznia', 'Iz 52, 7-10', 'Jakże są pożądane kroki posłańca'],
    ['epifania-nieszpory', 'Tt 3, 4-5', 'Ukazała się dobroć i miłość'],
  ])('%s has its own reading on other days', async (slug, sigla, passage) => {
    const text = await open(slug, ORDINARY_DAY);

    expect(text).toContain(sigla);
    expect(text).toContain(passage);
  });
});

describe.each(['epifania-jutrznia', 'epifania-nieszpory'])(
  'image in %s',
  slug => {
    it.each([
      ['2022-01-13', 1],
      ['2022-01-12', 0],
      ['2026-01-13', 0],
    ])('on %s appears %i times', async (date, count) => {
      await open(slug, date);

      expect(
        document.querySelectorAll('img[src="/banners/epiphany.jpg"]'),
      ).toHaveLength(count);
    });
  },
);
