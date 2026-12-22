import Router from 'next/router';
import { DateTime, Settings } from 'luxon';
import { getNextBoundary, resolveTemporalState } from './temporalState';
import type { TemporalState } from './temporalState';

// Upper bound for the timer, so that a changed clock or timezone and a delayed
// timer are noticed even when no browser event announces them.
const SAFETY_CHECK_MS = 60 * 1000;

type Computed = Readonly<{
  state: TemporalState;
  dateParam: string | null;
  offset: number;
  from: number;
  until: number;
}>;

const listeners = new Set<() => void>();
let computed: Computed | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

// The ?date of the page on screen; undefined until first needed.
let committedDateParam: string | null | undefined;

const readDateParam = (url: string) =>
  new URL(url, window.location.origin).searchParams.get('date');

// On back/forward the browser changes the URL while the old page is still
// mounted, so location.search cannot be read during rendering. This event comes
// right before the new page renders, for every kind of navigation.
if (typeof window !== 'undefined') {
  Router.events.on('beforeHistoryChange', (url: string) => {
    committedDateParam = readDateParam(url);
  });
}

const isSameState = (a: TemporalState, b: TemporalState) =>
  Object.keys(b).every(key => a[key] === b[key]);

export const getSnapshot = (): TemporalState => {
  if (committedDateParam === undefined) {
    committedDateParam = readDateParam(window.location.href);
  }

  const now = Settings.now();
  const dateParam = committedDateParam;
  const { offset } = DateTime.fromMillis(now);

  if (
    computed &&
    computed.dateParam === dateParam &&
    computed.offset === offset &&
    now >= computed.from &&
    now < computed.until
  ) {
    return computed.state;
  }

  const next = resolveTemporalState(now, dateParam);
  computed = {
    // Keep the reference: a new one would re-render the open prayer.
    state:
      computed && isSameState(computed.state, next) ? computed.state : next,
    dateParam,
    offset,
    from: now,
    until: getNextBoundary(now),
  };

  return computed.state;
};

// React compares snapshots, so listeners re-render only on a real change.
const refresh = () => {
  clearTimeout(timer);
  const now = Settings.now();
  timer = setTimeout(
    refresh,
    Math.min(Math.max(getNextBoundary(now) - now, 1), SAFETY_CHECK_MS),
  );
  listeners.forEach(listener => listener());
};

const handlePageShow = () => {
  committedDateParam = readDateParam(window.location.href);
  refresh();
};

const start = () => {
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('focus', refresh);
  window.addEventListener('pageshow', handlePageShow);
  Router.events.on('routeChangeComplete', refresh);
  refresh();
};

const stop = () => {
  document.removeEventListener('visibilitychange', refresh);
  window.removeEventListener('focus', refresh);
  window.removeEventListener('pageshow', handlePageShow);
  Router.events.off('routeChangeComplete', refresh);
  clearTimeout(timer);
};

export const subscribe = (listener: () => void) => {
  listeners.add(listener);
  if (listeners.size === 1) start();

  return () => {
    if (listeners.delete(listener) && listeners.size === 0) stop();
  };
};
