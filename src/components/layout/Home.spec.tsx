/** @jest-environment jsdom */
// Not next to the page: Next would treat a spec inside src/pages as a route.
import Router from 'next/router';
import { act, render } from '@testing-library/react';
import { DateTime, Settings } from 'luxon';
import Home from 'pages/index';

// Jest cannot load the logo that Layout imports.
jest.mock('components/layout/Layout', () => ({
  __esModule: true,
  default: ({ children }) => <main>{children}</main>,
}));
jest.mock('generated/home.json', () =>
  ['ordinary', 'advent', 'christmas', 'lent', 'easter', 'pentecost'].map(
    season => ({
      slug: `text-${season}`,
      ID: 1,
      day: 'niedziela',
      week: 1,
      type: 'jutrznia',
      season,
    }),
  ),
);

const PALM_SUNDAY = '/banners/palm-sunday.jpg';
const TRIDUUM = '/banners/triduum.jpg';

const openAt = (iso: string, search = '') => {
  jest.setSystemTime(DateTime.fromISO(iso).toMillis());
  Router.events.emit('beforeHistoryChange', `/${search}`, {});
  render(<Home />);
};
const passSecond = () => act(() => void jest.advanceTimersByTime(1000));
const texts = () =>
  Array.from(document.querySelectorAll('a[href^="/text-"]'), a =>
    a.getAttribute('href').replace(/^\/text-|\?.*$/g, ''),
  );
const banners = () =>
  Array.from(document.querySelectorAll('img'), img => img.getAttribute('src'));

beforeEach(() => {
  jest.useFakeTimers();
  Settings.defaultZone = 'Europe/Warsaw';
});

afterEach(() => {
  jest.useRealTimers();
  Settings.defaultZone = 'system';
});

describe('list of prayers', () => {
  it.each([
    ['2026-09-09', ['ordinary']],
    ['2026-12-01', ['advent']],
    ['2026-12-28', ['christmas']],
    ['2026-03-05', ['lent']],
    ['2026-04-01', []], // the calendar's pascha season has no texts
    ['2026-04-15', ['easter']],
    ['2026-05-20', ['pentecost']],
    ['2027-05-20', ['ordinary']], // not in the calendar
  ])('on %s holds the texts of %j', (date, seasons) => {
    openAt('2026-12-22T09:00', `?date=${date}`);

    expect(texts()).toEqual(seasons);
  });

  it('changes at Saturday 15:00 when a season begins on Sunday', () => {
    openAt('2026-11-28T14:59:59');
    expect(texts()).toEqual(['ordinary']);

    passSecond();
    expect(texts()).toEqual(['advent']);
  });
});

describe('banners', () => {
  it.each([
    ['2022-04-10', [PALM_SUNDAY]],
    ['2024-03-24', [PALM_SUNDAY]],
    ['2024-03-27', []],
    ['2024-03-28', [TRIDUUM]],
    ['2024-03-29', [TRIDUUM]],
    ['2024-03-30', [TRIDUUM]],
    ['2024-03-31', []],
  ])('on %s are %j', (date, expected) => {
    openAt('2026-12-22T09:00', `?date=${date}`);

    expect(banners()).toEqual(expected);
  });

  it('shows Palm Sunday from Saturday 15:00', () => {
    openAt('2024-03-23T14:59:59');
    expect(banners()).toEqual([]);

    passSecond();
    expect(banners()).toEqual([PALM_SUNDAY]);
  });

  it('ends the Triduum on Holy Saturday at 15:00', () => {
    openAt('2024-03-30T14:59:59');
    expect(banners()).toEqual([TRIDUUM]);

    passSecond();
    expect(banners()).toEqual([]);
  });
});
