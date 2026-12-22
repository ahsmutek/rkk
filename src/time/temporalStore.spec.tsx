/** @jest-environment jsdom */
import { StrictMode } from 'react';
import Router from 'next/router';
import { act, render } from '@testing-library/react';
import { DateTime, Settings } from 'luxon';
import { useTemporalState } from './index';
import type { TemporalState } from './index';
import { getSnapshot, subscribe } from './temporalStore';

const at = (iso: string) => DateTime.fromISO(iso).toMillis();
const SECOND = 1000;

let state: TemporalState;
let renders: number;

const Probe = () => {
  state = useTemporalState();
  renders += 1;
  return null;
};

/** What Next does on navigation: event, URL change, render, event. */
const navigate = (url: string) => {
  Router.events.emit('beforeHistoryChange', url, { shallow: false });
  window.history.pushState(null, '', url);
  Router.events.emit('routeChangeComplete', url, { shallow: false });
};

beforeEach(() => {
  jest.useFakeTimers();
  Settings.defaultZone = 'Europe/Warsaw';
  renders = 0;
  navigate('/');
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  Settings.defaultZone = 'system';
});

describe('clock', () => {
  it.each([
    [
      'midnight',
      '2026-12-25T00:00',
      'effectiveDate',
      '2026-12-24',
      '2026-12-25',
    ],
    ['Saturday 15:00', '2026-11-28T15:00', 'season', 'ordinary', 'advent'],
    ['a summer rotation', '2026-04-10T01:00', 'rotationIndex', 7, 8],
  ])('updates an open page at %s', (_, iso, key, before, after) => {
    jest.setSystemTime(at(iso) - SECOND);
    render(<Probe />);
    expect(state[key]).toBe(before);

    act(() => jest.advanceTimersByTime(SECOND - 1));
    expect(state[key]).toBe(before);

    act(() => jest.advanceTimersByTime(1));
    expect(state[key]).toBe(after);

    act(() => jest.advanceTimersByTime(SECOND));
    expect(state[key]).toBe(after);
  });

  it('keeps the reference and does not re-render between boundaries', () => {
    jest.setSystemTime(at('2026-12-22T09:00'));
    render(<Probe />);
    const [first, firstRenders] = [state, renders];

    act(() => jest.advanceTimersByTime(3 * 60 * 60 * SECOND));
    act(() => window.dispatchEvent(new Event('focus')) as unknown as void);

    expect(getSnapshot()).toBe(first);
    expect(renders).toBe(firstRenders);
  });

  it('keeps calendarDay when Saturday evening turns into Sunday', () => {
    jest.setSystemTime(at('2026-09-05T23:59:59'));
    render(<Probe />);
    const { calendarDay } = state;

    act(() => jest.advanceTimersByTime(SECOND));

    expect(state.isSundayEve).toBe(false);
    expect(state.calendarDay).toBe(calendarDay);
  });

  it.each([
    [
      'visibilitychange',
      () => document.dispatchEvent(new Event('visibilitychange')),
    ],
    ['focus', () => window.dispatchEvent(new Event('focus'))],
    ['pageshow', () => window.dispatchEvent(new Event('pageshow'))],
  ])('catches up after sleeping past boundaries on %s', (_, resume) => {
    jest.setSystemTime(at('2026-11-27T22:00'));
    render(<Probe />);

    jest.setSystemTime(at('2026-12-25T08:00'));
    act(() => void resume());

    expect(state.effectiveDate).toBe('2026-12-25');
    expect(state.season).toBe('christmas');
  });

  it('notices a clock moved backwards without any event', () => {
    jest.setSystemTime(at('2026-12-25T08:00'));
    render(<Probe />);

    jest.setSystemTime(at('2026-12-24T08:00'));
    act(() => jest.advanceTimersByTime(60 * SECOND));

    expect(state.effectiveDate).toBe('2026-12-24');
  });

  it('notices a timezone change without any event', () => {
    jest.setSystemTime(at('2026-12-24T23:00'));
    render(<Probe />);
    expect(state.effectiveDate).toBe('2026-12-24');

    Settings.defaultZone = 'Asia/Tokyo';
    act(() => jest.advanceTimersByTime(60 * SECOND));

    expect(state.effectiveDate).toBe('2026-12-25');
    expect(state.dayOfWeek).toBe('piątek');
  });
});

describe('subscription', () => {
  it('shares one timer and cleans everything up, also in Strict Mode', () => {
    const active = new Map<string, number>();
    const count = (type: string, by: number) =>
      active.set(type, (active.get(type) ?? 0) + by);
    [window, document].forEach(target => {
      const { addEventListener, removeEventListener } = target;
      jest.spyOn(target, 'addEventListener').mockImplementation(((
        ...args: Parameters<typeof addEventListener>
      ) => {
        count(args[0], 1);
        addEventListener.apply(target, args);
      }) as typeof addEventListener);
      jest.spyOn(target, 'removeEventListener').mockImplementation(((
        ...args: Parameters<typeof removeEventListener>
      ) => {
        count(args[0], -1);
        removeEventListener.apply(target, args);
      }) as typeof removeEventListener);
    });
    const ours = () =>
      ['visibilitychange', 'focus', 'pageshow'].map(type => active.get(type));

    const setTimer = jest.spyOn(global, 'setTimeout');
    const clearTimer = jest.spyOn(global, 'clearTimeout');
    const { unmount } = render(
      <StrictMode>
        <Probe />
        <Probe />
        <Probe />
      </StrictMode>,
    );
    expect(ours()).toEqual([1, 1, 1]);

    const lastTimer = setTimer.mock.results.at(-1).value;
    unmount();
    expect(ours()).toEqual([0, 0, 0]);
    expect(clearTimer).toHaveBeenLastCalledWith(lastTimer);
  });

  it('runs a single timer for many subscribers', () => {
    const before = jest.getTimerCount();
    const unsubscribe = [subscribe(jest.fn()), subscribe(jest.fn())];
    expect(jest.getTimerCount()).toBe(before + 1);

    jest.advanceTimersByTime(5 * 60 * SECOND);
    expect(jest.getTimerCount()).toBe(before + 1);

    unsubscribe.forEach(stop => stop());
    unsubscribe.forEach(stop => stop());
    expect(jest.getTimerCount()).toBe(before);
  });
});

describe('?date', () => {
  beforeEach(() => jest.setSystemTime(at('2026-12-22T09:00')));

  it('is read from the URL on a direct load', () => {
    window.history.replaceState(null, '', '/jutrznia?date=2026-04-05');

    jest.isolateModules(() => {
      const { getSnapshot: getFreshSnapshot } = require('./temporalStore');
      expect(getFreshSnapshot().explicitDate).toBe('2026-04-05');
    });
  });

  it('is already new when the next page renders for the first time', () => {
    Router.events.emit('beforeHistoryChange', '/?date=2026-04-05', {});

    expect(getSnapshot().effectiveDate).toBe('2026-04-05');
  });

  it('stays with the old page while back/forward loads the next one', () => {
    act(() => navigate('/?date=2026-04-05'));
    render(<Probe />);

    window.history.replaceState(null, '', '/?date=2026-02-18');
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.dispatchEvent(new Event('focus'));
    });
    expect(state.explicitDate).toBe('2026-04-05');

    act(() => {
      Router.events.emit('beforeHistoryChange', '/?date=2026-02-18', {});
      Router.events.emit('routeChangeComplete', '/?date=2026-02-18', {});
    });
    expect(state.explicitDate).toBe('2026-02-18');
  });

  it("is unchanged by Next's query update after hydration", () => {
    const url = '/jutrznia?date=2026-04-05';
    act(() => navigate(url));
    render(<Probe />);
    const [before, rendersBefore] = [state, renders];

    // `_h: 1` emits only this event.
    act(() =>
      Router.events.emit('beforeHistoryChange', url, { shallow: true }),
    );

    expect(getSnapshot()).toBe(before);
    expect(renders).toBe(rendersBefore);
  });

  it('is read again when the page returns from the back/forward cache', () => {
    render(<Probe />);
    window.history.replaceState(null, '', '/?date=2026-04-05');
    act(() => void window.dispatchEvent(new Event('pageshow')));

    expect(state.explicitDate).toBe('2026-04-05');
  });

  it('does not fall back to today at midnight', () => {
    act(() => navigate('/?date=2026-04-05'));
    render(<Probe />);
    act(() => jest.advanceTimersByTime(24 * 60 * 60 * SECOND));

    expect(state.effectiveDate).toBe('2026-04-05');
  });
});
