/** @jest-environment jsdom */
// Where the reader lands once the text, which arrives late, is on the page.
import { CONTENT_SCHEMA } from 'content/types';
import type { ContentManifest } from 'content/types';

const slugs = ['a', 'b'];
const mockManifest = {
  schema: CONTENT_SCHEMA,
  version: '1',
  bundles: {
    custom: { kind: 'custom', url: '/x', sha256: 'x', bytes: 1, slugs },
  },
} as unknown as ContentManifest;
const mockLoadEntry = jest.fn();

jest.mock('offline/contentStore', () => ({
  getManifest: async () => mockManifest,
  getBuiltInManifest: () => mockManifest,
  fetchManifest: async () => mockManifest,
  loadEntry: mockLoadEntry,
}));
jest.mock('components/layout/Layout', () => ({
  __esModule: true,
  default: ({ children }) => <main>{children}</main>,
}));
jest.mock('utils/useWakeLock', () => ({ useWakeLock: jest.fn() }));

const code = `function MDXContent() {
  return React.createElement('div', { id: 'text' },
    React.createElement('p', { id: 'część' }),
    React.createElement('p', { id: 'psalm' }));
}`;

const jumps: string[] = [];
const scrollTo = (y: number) =>
  Object.defineProperty(window, 'scrollY', { configurable: true, value: y });
const setHidden = (hidden: boolean) =>
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    value: hidden,
  });

let close: () => void = () => undefined;

/** A fresh document, as after a full page load of the given kind. */
const load = async (url: string, type = 'navigate', { ready = true } = {}) => {
  close();
  jest.resetModules();
  window.history.replaceState(null, '', url);
  scrollTo(0);
  jumps.length = 0;
  Object.defineProperty(performance, 'getEntriesByType', {
    configurable: true,
    value: () => [{ type }],
  });

  let release: () => void;
  mockLoadEntry.mockReset();
  mockLoadEntry.mockImplementation(async () => {
    if (!ready) await new Promise<void>(resolve => (release = resolve));
    return { title: '', code };
  });

  // Required anew, so that they share one copy of React.
  const { act, render } = require('@testing-library/react/pure');
  const {
    RouterContext,
  } = require('next/dist/shared/lib/router-context.shared-runtime');
  const PrayerPage = require('components/layout/PrayerPage').default;
  const page = () => (
    <RouterContext.Provider
      value={
        {
          isReady: true,
          query: { slug: window.location.pathname.slice(1) },
        } as never
      }
    >
      <PrayerPage kind="prayer" />
    </RouterContext.Provider>
  );
  const { rerender, unmount } = render(page());
  await act(async () => undefined);
  close = () => {
    unmount();
    close = () => undefined;
  };

  return {
    release: () => act(async () => release()),
    /** Client navigation inside the same document. */
    navigate: async (next: string) => {
      window.history.pushState(null, '', next);
      scrollTo(0);
      jumps.length = 0;
      rerender(page());
      await act(async () => undefined);
    },
    pass: (ms: number) => act(() => void jest.advanceTimersByTime(ms)),
  };
};
const leaveAt = (y: number) => {
  scrollTo(y);
  window.dispatchEvent(new Event('pagehide'));
};

// Compiling the modules for the first time can take longer than a test may. A
// test that timed out would leave its page mounted and break the later ones.
beforeAll(() => {
  require('@testing-library/react/pure');
  require('components/layout/PrayerPage');
}, 60_000);

beforeAll(() => {
  Object.assign(global, { IS_REACT_ACT_ENVIRONMENT: true });
  Element.prototype.scrollIntoView = function scrollIntoView() {
    jumps.push(`#${this.id}`);
    scrollTo(300);
  };
  window.scrollTo = ((_x: number, y: number) => {
    jumps.push(String(y));
    scrollTo(y);
  }) as typeof window.scrollTo;
});
beforeEach(() => {
  jest.useFakeTimers();
  sessionStorage.clear();
});
afterEach(() => {
  close();
  jest.useRealTimers();
});

describe('address of a section', () => {
  test.each([
    ['/a#psalm', '#psalm'],
    ['/a#cz%C4%99%C5%9B%C4%87', '#część'],
  ])('%s opens at the section', async (url, target) => {
    await load(url);
    expect(jumps).toEqual([target]);
  });

  test.each(['/a', '/a#', '/a#brak', '/a#%E0%A4%A'])(
    '%s opens at the top',
    async url => {
      await load(url);
      expect(document.querySelector('#text')).not.toBeNull();
      expect(jumps).toEqual([]);
    },
  );

  test('works after client navigation', async () => {
    const { navigate } = await load('/a#psalm');
    await navigate('/b#psalm');
    expect(jumps).toEqual(['#psalm']);
  });

  test('works after a reload from the top', async () => {
    await load('/a#psalm');
    leaveAt(0);
    await load('/a#psalm', 'reload');
    expect(jumps).toEqual(['#psalm']);
  });

  test('gives way to the restored position', async () => {
    await load('/a#psalm');
    leaveAt(900);
    await load('/a#psalm', 'reload');
    expect(jumps).toEqual(['900']);
  });

  test('gives way to a scroll made while loading', async () => {
    const { release } = await load('/a#psalm', 'navigate', { ready: false });
    scrollTo(40);
    await release();
    expect(jumps).toEqual([]);
  });
});

describe('reading position', () => {
  test('is kept for each address', async () => {
    await load('/a');
    leaveAt(900);
    await load('/b');
    leaveAt(500);

    await load('/a', 'back_forward');
    expect(jumps).toEqual(['900']);
    leaveAt(900);
    await load('/b', 'back_forward');
    expect(jumps).toEqual(['500']);
  });

  test('is not used when the page is opened anew', async () => {
    await load('/a');
    leaveAt(900);
    await load('/a');
    expect(jumps).toEqual([]);
  });

  test('is kept when the system discards a hidden page', async () => {
    await load('/a');
    scrollTo(900);
    setHidden(true);
    document.dispatchEvent(new Event('visibilitychange'));
    setHidden(false);
    await load('/a', 'reload');
    expect(jumps).toEqual(['900']);
  });

  test('survives leaving before the text has arrived', async () => {
    await load('/a');
    leaveAt(900);
    await load('/a', 'reload', { ready: false });
    leaveAt(0);
    await load('/a', 'reload');
    expect(jumps).toEqual(['900']);
  });

  test('does not fill the storage', async () => {
    await load('/a');
    leaveAt(1);
    const small = JSON.stringify(sessionStorage).length;
    for (let i = 0; i < 200; i += 1) {
      window.history.replaceState(null, '', `/a?date=${i}`);
      leaveAt(i);
    }
    expect(JSON.stringify(sessionStorage).length).toBeLessThan(small * 60);
  });

  test('ignores damaged storage', async () => {
    await load('/a');
    leaveAt(900);
    Object.keys(sessionStorage).forEach(key =>
      sessionStorage.setItem(key, '{"a":'),
    );
    await load('/a', 'reload');
    expect(document.querySelector('#text')).not.toBeNull();
    leaveAt(700);
    await load('/a', 'reload');
    expect(jumps).toEqual(['700']);
  });
});

describe('slow text', () => {
  const status = () => document.querySelector('[role=status]')?.textContent;

  test('is announced after a moment, until it arrives', async () => {
    const { pass, release } = await load('/a', 'navigate', { ready: false });
    pass(1400);
    expect(status()).toBe('');
    pass(200);
    expect(status()).toBe('Wczytywanie…');
    await release();
    expect(document.querySelector('[role=status]')).toBeNull();
    expect(document.querySelector('#text')).not.toBeNull();
  });
});
