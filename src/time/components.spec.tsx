/** @jest-environment jsdom */
import { TextEncoder } from 'util';
import Router from 'next/router';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { DateTime, Settings } from 'luxon';
import { calendar } from 'calendar/calendar';
import { CalendarFacade } from 'components/layout/CalendarFacade';
import { CustomPrayersGroup } from 'components/layout/CustomPrayersGroup';
import GoBackButton from 'components/layout/GoBackButton';
import { InfoForDayFacade } from 'components/layout/InfoForDayFacade';
import PrayersList from 'components/layout/PrayersList';
import {
  Benedictus,
  BlessingAndConcludingVersicle,
  CustomIntercessions,
  Magnificat,
  OpeningVersicle,
  WeeklyRotation,
} from 'components/prayers';
import { copy } from 'consts/copy';
import type { SeasonPrayerListItem } from 'content/types';
import { getCalendarDay } from 'utils/date';

jest.mock('react-calendar/dist/Calendar.css', () => ({}));

const at = (iso: string) => DateTime.fromISO(iso).toMillis();
const text = () => document.body.textContent;
const hrefs = () =>
  Array.from(document.querySelectorAll('a'), a => a.getAttribute('href'));
const open = (url: string) =>
  act(() => {
    Router.events.emit('beforeHistoryChange', url, {});
    Router.events.emit('routeChangeComplete', url, {});
  });
const passSecond = () => act(() => void jest.advanceTimersByTime(1000));

const prayers = [
  ['sobota-2-jutrznia', 'sobota', 2],
  ['niedziela-1-jutrznia', 'niedziela', 1],
].map(([slug, day, week], ID) => ({
  slug,
  ID,
  day,
  week,
  type: `${day} ${week}`,
  season: 'ordinary',
})) as SeasonPrayerListItem[];

beforeEach(() => {
  jest.useFakeTimers();
  Settings.defaultZone = 'Europe/Warsaw';
  open('/');
});

afterEach(() => {
  jest.useRealTimers();
  Settings.defaultZone = 'system';
});

describe('day header', () => {
  it('follows midnight', () => {
    jest.setSystemTime(at('2026-12-22T23:59:59'));
    render(<InfoForDayFacade />);
    expect(text()).toContain('Wtorek, 22 grudnia 2026');

    passSecond();
    expect(text()).toContain('Środa, 23 grudnia 2026');
  });

  it('keeps a picked day until midnight', () => {
    jest.setSystemTime(at('2026-12-22T09:00'));
    render(<InfoForDayFacade />);
    fireEvent.click(screen.getByText('❮'));

    act(() => void jest.advanceTimersByTime(15 * 60 * 60 * 1000 - 1000));
    expect(text()).toContain('Poniedziałek, 21 grudnia 2026');

    passSecond();
    expect(text()).toContain('Środa, 23 grudnia 2026');
  });

  it('drops a picked day after several days asleep', () => {
    jest.setSystemTime(at('2026-12-22T09:00'));
    render(<InfoForDayFacade />);
    fireEvent.click(screen.getByText('❯'));
    expect(text()).toContain('Środa, 23 grudnia 2026');

    jest.setSystemTime(at('2026-12-25T08:00'));
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(text()).toContain('Piątek, 25 grudnia 2026');
  });

  it('keeps a day picked from ?date across midnight', () => {
    jest.setSystemTime(at('2026-12-22T23:59:59'));
    open('/?date=2026-04-05');
    render(<InfoForDayFacade />);
    fireEvent.click(screen.getByText('❯'));

    passSecond();
    expect(text()).toContain('Poniedziałek, 6 kwietnia 2026');
  });

  it('keeps the plain day on Saturday evening', () => {
    jest.setSystemTime(at('2026-09-05T16:00'));
    render(<InfoForDayFacade />);

    expect(text()).toContain('Sobota, 5 września 2026');
  });

  it('starts from ?date and moves from there', () => {
    jest.setSystemTime(at('2026-12-22T09:00'));
    open('/?date=2026-04-05');
    render(<InfoForDayFacade />);
    expect(text()).toContain('Niedziela, 5 kwietnia 2026');

    fireEvent.click(screen.getByText('❯'));
    expect(text()).toContain('Poniedziałek, 6 kwietnia 2026');

    open('/?date=2026-02-18');
    expect(text()).toContain('Środa, 18 lutego 2026');
  });

  it('can leave a day that the calendar does not cover', () => {
    const lastDay = DateTime.fromISO(calendar[calendar.length - 1].date);
    jest.setSystemTime(lastDay.plus({ days: 1, hours: 9 }).toMillis());
    render(<InfoForDayFacade />);
    expect(text()).toContain(copy.notToday);
    expect(screen.getByText('❯').getAttribute('role')).toBeNull();

    fireEvent.click(screen.getByText('❮'));
    expect(text()).toContain(lastDay.setLocale('pl').toFormat('d MMMM yyyy'));

    fireEvent.click(screen.getByText('❯'));
    expect(text()).toContain(copy.notToday);
  });

  it('can cross the gap in the calendar', () => {
    jest.setSystemTime(at('2024-11-04T09:00'));
    render(<InfoForDayFacade />);
    fireEvent.click(screen.getByText('❯'));
    expect(text()).toContain(copy.notToday);

    fireEvent.click(screen.getByText('❯'));
    expect(text()).toContain('Środa, 6 listopada 2024');
  });

  it.each([
    ['2026-03-05', 0], // Thursday in Lent
    ['2026-03-06', 1], // Friday in Lent
    ['2026-03-07', 0], // Saturday in Lent
    ['2026-09-04', 0], // Friday outside Lent
  ])('on %s links to the Stations of the Cross %i times', (date, count) => {
    open(`/?date=${date}`);
    render(<InfoForDayFacade />);

    ['droga-krzyzowa', 'droga-krzyzowa-biblijna'].forEach(slug =>
      expect(
        hrefs().filter(href => href === `/${slug}?date=${date}`),
      ).toHaveLength(count),
    );
  });

  it('links from the site root and keeps ?date', () => {
    jest.setSystemTime(at('2026-12-22T09:00'));
    open('/?date=2026-04-05');
    render(<InfoForDayFacade />);

    const internal = hrefs().filter(href => !href.startsWith('https://'));
    expect(internal).toContain('/droga-swiatla?date=2026-04-05');
    internal.forEach(href => expect(href).toMatch(/^\/.+\?date=2026-04-05$/));
  });
});

describe('calendar page', () => {
  // react-calendar always works in the device zone.
  beforeEach(() => {
    Settings.defaultZone = 'system';
  });

  it('returns to the current day and month at midnight', () => {
    jest.setSystemTime(at('2026-12-31T23:59:59') - 24 * 60 * 60 * 1000);
    render(<CalendarFacade />);
    fireEvent.click(screen.getByText('‹'));
    fireEvent.click(screen.getByText('10'));
    expect(text()).toContain('Wtorek, 10 listopada 2026');

    passSecond();
    expect(text()).toContain('Czwartek, 31 grudnia 2026');
    expect(
      document.querySelector('.react-calendar__navigation__label').textContent,
    ).toMatch(/December|grudzień/);
  });

  it('follows midnight, then the picked day', () => {
    jest.setSystemTime(at('2026-12-22T23:59:59'));
    render(<CalendarFacade />);
    passSecond();
    expect(text()).toContain('Środa, 23 grudnia 2026');

    fireEvent.click(screen.getByText('10'));
    expect(text()).toContain('Czwartek, 10 grudnia 2026');
  });

  it('starts from ?date', () => {
    jest.setSystemTime(at('2026-12-22T09:00'));
    open('/kalendarz?date=2026-04-15');
    render(<CalendarFacade />);
    expect(text()).toContain('Środa, 15 kwietnia 2026');

    fireEvent.click(screen.getByText('16'));
    expect(text()).toContain('Czwartek, 16 kwietnia 2026');
  });
});

describe('lists', () => {
  const dotted = () =>
    document.querySelector('.bg-green-400')?.parentElement.textContent.trim();

  it('moves the dot at Saturday 15:00', () => {
    jest.setSystemTime(at('2026-09-05T14:59:59'));
    render(<PrayersList prayers={prayers} />);
    expect(dotted()).toBe('Sobota');

    passSecond();
    expect(dotted()).toBe('Niedziela');
  });

  it('marks a recurring celebration on its effective day', () => {
    jest.setSystemTime(at('2026-12-24T23:59:59'));
    const prayer = {
      slug: 'a',
      type: 'jutrznia',
      recurring: true,
      date: { ISO: '2021-12-25', formatted: '25 grudnia' },
    };
    render(<CustomPrayersGroup prayers={['Narodzenie', [prayer]]} />);
    expect(dotted()).toBeUndefined();

    passSecond();
    expect(dotted()).toContain('Narodzenie');
  });

  it.each([
    ['recurring', true, '2021-09-05', '2021-09-06'],
    ['exact', false, '2026-09-05', '2026-09-06'],
  ])(
    'moves the dot of %s dates to Sunday at Saturday 15:00',
    (_, recurring, saturday, sunday) => {
      jest.setSystemTime(at('2026-09-05T14:59:59'));
      const group = (title: string, ISO: string) => {
        const date = { ISO, formatted: 'dzień' };
        const prayer = { slug: title, type: 'jutrznia', recurring, date };
        return <CustomPrayersGroup prayers={[title, [prayer]]} />;
      };
      render(
        <>
          {group('Wspomnienie', saturday)}
          {group('Uroczystość', sunday)}
        </>,
      );
      expect(dotted()).toContain('Wspomnienie');

      passSecond();
      expect(dotted()).toContain('Uroczystość');
      expect(document.querySelectorAll('.bg-green-400')).toHaveLength(1);
    },
  );

  it('does not mark an exact date in another year', () => {
    open('/?date=2026-09-06');
    const date = { ISO: '2025-09-06', formatted: 'dzień' };
    const prayer = { slug: 'a', type: 'jutrznia', recurring: false, date };
    render(<CustomPrayersGroup prayers={['Uroczystość', [prayer]]} />);

    expect(dotted()).toBeUndefined();
  });

  it('carries ?date in links', () => {
    open('/?date=2026-04-05');
    render(<PrayersList prayers={prayers} />);
    render(<GoBackButton />);

    expect(hrefs()).toEqual([
      '/niedziela-1-jutrznia?date=2026-04-05',
      '/sobota-2-jutrznia?date=2026-04-05',
      '/?date=2026-04-05',
    ]);
  });
});

describe('open prayer', () => {
  it('switches the season parts in place at Saturday 15:00', () => {
    jest.setSystemTime(at('2026-11-28T14:59:59'));
    render(<BlessingAndConcludingVersicle />);
    const section = document.querySelector('.section');
    expect(text()).not.toContain('Maranatha');

    passSecond();
    expect(text()).toContain('Maranatha');
    expect(document.querySelector('.section')).toBe(section);
  });

  it('drops the alleluia when Lent begins', () => {
    jest.setSystemTime(at('2026-02-17T23:59:59'));
    render(<OpeningVersicle />);
    expect(text()).toContain('Alleluja');

    passSecond();
    expect(text()).not.toContain('Alleluja');
  });

  it.each([
    ['2026-03-05', 'lent', false],
    ['2026-04-01', 'pascha', false],
    ['2026-04-15', 'easter', true],
    ['2026-09-09', 'ordinary', true],
  ])('on %s (%s) opens with alleluia: %s', (date, season, hasAlleluia) => {
    expect(getCalendarDay(date).season).toBe(season);
    open(`/x?date=${date}`);
    render(<OpeningVersicle />);

    expect(text().includes('Alleluja')).toBe(hasAlleluia);
  });

  it.each([
    ['2022-10-03', false],
    ['2022-10-04', true],
    ['2022-10-05', false],
    ['2026-10-04', false],
  ])('on %s has the prayer of St Francis: %s', (date, isShown) => {
    open(`/x?date=${date}`);
    render(<BlessingAndConcludingVersicle />);

    expect(text().includes('uczyń z nas narzędzia Twojego pokoju')).toBe(
      isShown,
    );
  });

  it.each([
    ['2026-01-17', false],
    ['2026-01-18', true],
    ['2026-01-25', true],
    ['2026-01-26', false],
    ['2026-02-18', false],
  ])('on %s has the unity prayer: %s', (date, isShown) => {
    open(`/x?date=${date}`);
    render(<CustomIntercessions type="lauds" />);

    expect(text().includes('Chemin Neuf')).toBe(isShown);
  });

  it('uses the antiphons of the day', () => {
    jest.setSystemTime(at('2026-12-22T09:00'));
    const { calendar } = jest.requireActual('calendar/calendar');
    const find = (key: string) => calendar.find(day => day[key]?.antiphon);

    [
      ['lauds', <Benedictus key="lauds" antiphon="zwykła" />],
      ['vespers', <Magnificat key="v" antiphon="zwykła" isEve={false} />],
      ['eve', <Magnificat key="eve" antiphon="zwykła" isEve />],
    ].forEach(([key, element]: [string, JSX.Element]) => {
      const day = find(key);
      open(`/x?date=${day.date}`);
      const { unmount } = render(element);
      expect(text()).toContain(getCalendarDay(day.date)[key].antiphon);
      unmount();
    });
  });

  it('shows the unity prayer from the eve of Sunday 18 January', () => {
    jest.setSystemTime(at('2026-01-17T14:59:59'));
    render(<CustomIntercessions type="lauds" />);
    expect(text()).not.toContain('Chemin Neuf');

    passSecond();
    expect(text()).toContain('Chemin Neuf');
  });

  it('rotates at 01:00 in summer, also with ?date', () => {
    jest.setSystemTime(at('2026-04-10T00:59:59'));
    open('/x?date=2026-06-10');
    render(<WeeklyRotation>{['zero', 'one', 'two']}</WeeklyRotation>);
    expect(text()).toBe('one');

    passSecond();
    expect(text()).toBe('two');
  });
});

it('renders nothing dated on the server and hydrates without errors', () => {
  Object.assign(global, { TextEncoder });
  const { renderToString } = require('react-dom/server');
  jest.setSystemTime(at('2026-11-28T16:00'));
  open('/?date=2026-04-05');
  const page = (
    <>
      <InfoForDayFacade />
      <CalendarFacade />
      <PrayersList prayers={prayers} />
      <GoBackButton />
      <OpeningVersicle />
      <BlessingAndConcludingVersicle />
    </>
  );

  const container = document.createElement('div');
  container.innerHTML = renderToString(page);
  expect(container.textContent).not.toMatch(/20\d\d|Maranatha|Alleluja/);
  expect(container.innerHTML).not.toMatch(/bg-green-400|date=/);

  const error = jest.spyOn(console, 'error');
  act(() => {
    hydrateRoot(container, page);
  });
  expect(error).not.toHaveBeenCalled();
  expect(container.textContent).toContain('5 kwietnia 2026');
});
