import { useEffect, useLayoutEffect, useRef } from 'react';

const STORAGE_KEY = 'readingPositions';
const MAX_POSITIONS = 30;

type Position = readonly [url: string, y: number];

const useBrowserLayoutEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect;

// Only the first page of a document can follow a reload or a full page "back".
let isFirstPage = true;

/** Oldest first, one for each URL. */
function readPositions(): Position[] {
  try {
    const positions = JSON.parse(sessionStorage.getItem(STORAGE_KEY));
    return Array.isArray(positions) ? positions : [];
  } catch {
    return [];
  }
}

function savePosition() {
  const url = window.location.href;
  const others = readPositions().filter(([savedUrl]) => savedUrl !== url);
  const positions = [...others, [url, window.scrollY]].slice(-MAX_POSITIONS);
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(positions));
  } catch {
    // Storage is blocked: the page opens at the top.
  }
}

function getRestoredPosition() {
  const [entry] = performance.getEntriesByType?.('navigation') ?? [];
  const type = (entry as PerformanceNavigationTiming | undefined)?.type;
  if (!isFirstPage || (type !== 'reload' && type !== 'back_forward')) return 0;

  const saved = readPositions().find(([url]) => url === window.location.href);
  return saved?.[1] ?? 0;
}

function getHashTarget() {
  const id = window.location.hash.slice(1);
  try {
    return document.getElementById(decodeURIComponent(id));
  } catch {
    return document.getElementById(id); // not a valid encoding
  }
}

/**
 * Restores the reading position after a reload or "back", also of a page that
 * the system discarded in the background, or else goes to the section named in
 * the URL. The browser does both too early, before the text is there.
 */
export function useInitialScroll(
  slug: string | undefined,
  isContentReady: boolean,
) {
  const isPlaced = useRef(false);

  useEffect(() => {
    // Leaving before the text has arrived must not replace a saved position.
    const save = () => isPlaced.current && savePosition();
    // A discarded page gets no pagehide, only this earlier event.
    const saveWhenHidden = () => document.hidden && save();

    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', saveWhenHidden);
    return () => {
      isFirstPage = false;
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', saveWhenHidden);
    };
  }, []);

  useBrowserLayoutEffect(
    () => () => {
      isPlaced.current = false;
    },
    [slug],
  );

  useBrowserLayoutEffect(() => {
    if (!isContentReady || isPlaced.current) return;

    isPlaced.current = true;
    const restoredPosition = getRestoredPosition();
    isFirstPage = false;
    if (window.scrollY !== 0) return; // the user or the browser was first

    if (restoredPosition > 0) {
      window.scrollTo(0, restoredPosition);
    } else {
      getHashTarget()?.scrollIntoView();
    }
  }, [slug, isContentReady]);
}
