/** @jest-environment jsdom */
// The real page, time engine, content store and generated bundles together under
// Strict Mode, which a production build cannot show.
import { StrictMode } from 'react';
import fs from 'fs';
import path from 'path';
import { TextDecoder } from 'util';
import { RouterContext } from 'next/dist/shared/lib/router-context.shared-runtime';
import { act, render } from '@testing-library/react';
import PrayerPage from 'components/layout/PrayerPage';

jest.mock('components/layout/Layout', () => ({
  __esModule: true,
  default: ({ children }) => <main>{children}</main>,
}));
jest.mock('utils/useWakeLock', () => ({ useWakeLock: jest.fn() }));

const requests: string[] = [];

beforeAll(() => {
  Object.assign(global, { TextDecoder });
  // No Cache Storage in jsdom: every text comes through this.
  global.fetch = jest.fn(async (url: string) => {
    requests.push(url);
    const bytes = fs.readFileSync(path.join(process.cwd(), 'public', url));
    return {
      ok: true,
      headers: { get: () => 'application/json' },
      arrayBuffer: async () => Uint8Array.from(bytes).buffer,
      json: async () => JSON.parse(bytes.toString()),
    };
  }) as unknown as typeof fetch;
});

const router = {
  isReady: true,
  query: { slug: 'niedziela-1-jutrznia' },
  asPath: '/niedziela-1-jutrznia',
  push: jest.fn(async () => true),
  replace: jest.fn(async () => true),
  prefetch: jest.fn(async () => undefined),
};

const page = () => (
  <StrictMode>
    <RouterContext.Provider value={router as never}>
      <PrayerPage kind="prayer" />
    </RouterContext.Provider>
  </StrictMode>
);

const settle = async () => {
  for (let i = 0; i < 10; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
  }
};

test('crosses into Christmas with one request per bundle and one timer', async () => {
  jest.useFakeTimers({ now: new Date(2026, 11, 24, 23, 59, 59) });
  const view = render(page());
  await settle();
  const advent = view.container.textContent;
  expect(advent.length).toBeGreaterThan(1000);
  expect(jest.getTimerCount()).toBe(1);

  await act(async () => {
    jest.advanceTimersByTime(1000);
  });
  await settle();
  const christmas = view.container.textContent;
  expect(christmas).not.toBe(advent);
  expect(view.container.querySelector('.invisible')).toBeNull();

  expect(requests.map(url => url.split('.')[0])).toEqual([
    '/content/advent',
    '/content/christmas',
  ]);
  expect(jest.getTimerCount()).toBe(1);

  view.unmount();
  expect(jest.getTimerCount()).toBe(0);

  // The same text as a page opened after the boundary.
  const fresh = render(page());
  await settle();
  expect(fresh.container.textContent).toBe(christmas);
  fresh.unmount();
});
