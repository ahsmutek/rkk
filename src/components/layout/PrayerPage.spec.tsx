/** @jest-environment jsdom */
import { StrictMode } from 'react';
import Router from 'next/router';
import { RouterContext } from 'next/dist/shared/lib/router-context.shared-runtime';
import { act, fireEvent, render } from '@testing-library/react';
import { DateTime, Settings } from 'luxon';
import PrayerPage from 'components/layout/PrayerPage';
import { copy } from 'consts/copy';
import type { ContentEntry, ContentManifest } from 'content/types';
import * as store from 'offline/contentStore';

jest.mock('offline/contentStore', () => ({
  getManifest: jest.fn(),
  getBuiltInManifest: jest.fn(),
  fetchManifest: jest.fn(),
  loadEntry: jest.fn(),
}));
// Jest cannot load the logo that Layout imports.
jest.mock('components/layout/Layout', () => ({
  __esModule: true,
  default: ({ title, children }) => (
    <main data-title={title ?? 'default'}>{children}</main>
  ),
}));
jest.mock('utils/useWakeLock', () => ({ useWakeLock: jest.fn() }));

const mocked = store as jest.Mocked<typeof store>;

const manifest = (bundles: Record<string, string[]>) =>
  ({
    schema: 1,
    version: '1',
    bundles: Object.fromEntries(
      Object.entries(bundles).map(([name, slugs]) => [
        name,
        {
          kind: name.startsWith('vol-')
            ? 'reading'
            : name === 'custom'
              ? 'custom'
              : 'season',
          url: `/content/${name}.json`,
          sha256: name,
          bytes: 1,
          slugs,
        },
      ]),
    ),
  }) as ContentManifest;

const known = manifest({
  ordinary: ['a', 'b'],
  advent: ['a', 'b', 'only-advent'],
  christmas: ['a', 'b'],
  custom: ['own'],
  'vol-1': ['czytanie'],
});

const entry = (text: string, title = text): ContentEntry => ({
  title,
  code: `function MDXContent() {
    return React.createElement('p', { id: 'text' }, ${JSON.stringify(text)},
      ' ', calendar ? calendar.date : 'brak');
  }`,
});

const replace = jest.fn();
let show: (slug: string | undefined, kind?: 'prayer' | 'reading') => void;

const page = (slug: string | undefined, kind: 'prayer' | 'reading') => (
  <StrictMode>
    <RouterContext.Provider
      value={
        {
          isReady: slug !== undefined,
          query: slug === undefined ? {} : { slug },
          replace,
        } as never
      }
    >
      <PrayerPage kind={kind} />
    </RouterContext.Provider>
  </StrictMode>
);

const flush = () => act(async () => undefined);
const openAt = async (
  iso: string,
  slug: string | undefined,
  {
    kind = 'prayer',
    search = '',
  }: { kind?: 'prayer' | 'reading'; search?: string } = {},
) => {
  jest.setSystemTime(DateTime.fromISO(iso).toMillis());
  Router.events.emit('beforeHistoryChange', `/x${search}`, {});
  const { rerender } = render(page(slug, kind));
  show = (next, nextKind = kind) => rerender(page(next, nextKind));
  await flush();
};
const pass = (ms: number) => act(() => void jest.advanceTimersByTime(ms));

const text = () => document.querySelector('#text');
const isShown = () => text() !== null && !text().closest('.invisible');

beforeEach(() => {
  jest.useFakeTimers();
  Settings.defaultZone = 'Europe/Warsaw';
  replace.mockReset();
  mocked.getManifest.mockResolvedValue(known);
  mocked.getBuiltInManifest.mockReturnValue(known);
  mocked.fetchManifest.mockResolvedValue(known);
  mocked.loadEntry.mockReset();
  mocked.loadEntry.mockImplementation(async (bundle, slug) =>
    entry(`${bundle}/${slug}`),
  );
});

afterEach(() => {
  jest.useRealTimers();
  Settings.defaultZone = 'system';
});

/** Holds back every loadEntry() until its text is released. */
const holdTexts = () => {
  const held: Record<string, () => void> = {};
  mocked.loadEntry.mockImplementation(
    (bundle, slug) =>
      new Promise(resolve => {
        const id = `${bundle}/${slug}`;
        const previous = held[id];
        held[id] = () => {
          previous?.();
          resolve(entry(id));
        };
      }),
  );
  return (id: string) => act(async () => held[id]());
};

test('waits for the router before it asks for a text', async () => {
  await openAt('2026-12-22T10:00', undefined);
  expect(mocked.loadEntry).not.toHaveBeenCalled();

  show('a');
  await flush();
  expect(text().textContent).toBe('advent/a 2026-12-22');
});

test('replaces the text when the season changes on an open page', async () => {
  await openAt('2026-12-24T23:59:59', 'a');
  expect(text().textContent).toBe('advent/a 2026-12-24');

  const release = holdTexts();
  pass(1000);
  expect(isShown()).toBe(false);
  await flush();
  expect(isShown()).toBe(false);
  pass(1500);
  expect(document.querySelector('[role=status]').textContent).toBe(
    copy.loading,
  );

  await release('christmas/a');
  expect(isShown()).toBe(true);
  expect(text().textContent).toBe('christmas/a 2026-12-25');
  expect(replace).not.toHaveBeenCalled();
});

test('follows ?date instead of the clock', async () => {
  await openAt('2026-12-22T10:00', 'a', { search: '?date=2026-12-25' });
  expect(text().textContent).toBe('christmas/a 2026-12-25');
});

test('keeps a custom prayer and does not load it again', async () => {
  await openAt('2026-12-24T23:59:59', 'own');
  mocked.loadEntry.mockClear();

  pass(1000);
  await flush();
  expect(isShown()).toBe(true);
  expect(text().textContent).toBe('custom/own 2026-12-25');
  expect(mocked.loadEntry).not.toHaveBeenCalled();
});

test('does not touch the prayer while the day stays the same', async () => {
  await openAt('2026-12-22T10:00', 'a');
  const before = text();

  mocked.loadEntry.mockImplementation(async () => entry('nowa wersja'));
  pass(3 * 60 * 60 * 1000);
  await flush();
  expect(text()).toBe(before);
});

test('ignores a text that arrives after the user went elsewhere', async () => {
  const release = holdTexts();
  await openAt('2026-12-22T10:00', 'a');
  show('b');
  await flush();

  await release('advent/a');
  expect(text()).toBeNull();
  await release('advent/b');
  expect(text().textContent).toBe('advent/b 2026-12-22');

  show('a');
  expect(text()).toBeNull();
});

test('leaves an unknown address only after asking the server', async () => {
  await openAt('2026-12-22T10:00', 'nie-ma');
  expect(mocked.fetchManifest).toHaveBeenCalled();
  expect(replace).toHaveBeenCalledWith('/');
});

test('opens a prayer that only the server knows', async () => {
  mocked.fetchManifest.mockResolvedValue(manifest({ custom: ['nowa'] }));
  await openAt('2026-12-22T10:00', 'nowa');
  expect(text().textContent).toBe('custom/nowa 2026-12-22');
  expect(replace).not.toHaveBeenCalled();
});

test('does not reject an unknown address while offline', async () => {
  mocked.fetchManifest.mockResolvedValue(null);
  await openAt('2026-12-22T10:00', 'nowa');
  expect(document.body.textContent).toContain(copy.offlineDesc);
  expect(replace).not.toHaveBeenCalled();
});

test('says when the season has no such prayer', async () => {
  await openAt('2026-12-24T23:59:59', 'only-advent');
  expect(isShown()).toBe(true);

  pass(1000);
  await flush();
  expect(text()).toBeNull();
  expect(document.body.textContent).toContain(copy.missingInSeason);
  expect(document.body.textContent).toContain(copy.backToList);
  expect(replace).not.toHaveBeenCalled();
});

test.each(['online event', 'button'])(
  'recovers an unavailable text: %s',
  async way => {
    mocked.loadEntry.mockRejectedValue(new Error('offline'));
    await openAt('2026-12-22T10:00', 'a');
    expect(document.body.textContent).toContain(copy.offlineHeader);

    mocked.loadEntry.mockResolvedValue(entry('jest'));
    if (way === 'button') {
      const buttons = Array.from(document.querySelectorAll('button'));
      fireEvent.click(buttons.find(b => b.textContent === copy.reloadPage));
    } else {
      fireEvent(window, new Event('online'));
    }
    await flush();
    expect(document.body.textContent).not.toContain(copy.offlineHeader);
    expect(text().textContent).toBe('jest 2026-12-22');
  },
);

test('explains ordinary texts outside the calendar, seasonal only', async () => {
  await openAt('2031-01-10T10:00', 'a');
  expect(text().textContent).toBe('ordinary/a brak');
  expect(document.body.textContent).toContain(copy.notToday);

  show('own');
  await flush();
  expect(text().textContent).toBe('custom/own brak');
  expect(document.body.textContent).not.toContain(copy.notToday);
});

test('opens readings from their own bundles', async () => {
  await openAt('2026-12-22T10:00', 'czytanie', { kind: 'reading' });
  expect(text().textContent).toBe('vol-1/czytanie 2026-12-22');

  show('a');
  await flush();
  expect(replace).toHaveBeenCalledWith('/');
});

test('uses the title of the text, or the default one when empty', async () => {
  const title = () => document.querySelector('main').dataset.title;
  await openAt('2026-12-22T10:00', 'a');
  expect(title()).toBe('advent/a');

  mocked.loadEntry.mockResolvedValue(entry('tekst', ''));
  show('b');
  await flush();
  expect(title()).toBe('default');
});
