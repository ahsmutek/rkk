import { useCallback, useEffect, useState } from 'react';
import type { SeasonType } from 'calendar/calendar';
import { resolvePrayer, resolveReading } from 'content/resolve';
import type {
  ContentEntry,
  ContentManifest,
  ContentResolution,
} from 'content/types';
import {
  fetchManifest,
  getBuiltInManifest,
  getManifest,
  loadEntry,
} from 'offline/contentStore';

export type TextKind = 'prayer' | 'reading';

type Outcome =
  | Readonly<{ status: 'ready'; entry: ContentEntry }>
  | Readonly<{ status: 'missing-in-season' | 'unknown' | 'unavailable' }>;

type Loaded = Readonly<{
  slug: string;
  /** The season this outcome depends on; null when it holds in every season. */
  season: SeasonType | null;
  outcome: Outcome;
}>;

export type PrayerText =
  | Readonly<{ status: 'loading' }>
  | Exclude<Outcome, { status: 'ready' }>
  | Readonly<{
      status: 'ready';
      entry: ContentEntry;
      isSeasonal: boolean;
      /** The season has changed and its text is loading: do not show this one. */
      isOutdated: boolean;
    }>;

/** Null when no known manifest has the slug and the server cannot be asked. */
async function findText(
  resolve: (manifest: ContentManifest) => ContentResolution,
): Promise<ContentResolution | null> {
  const known = [await getManifest(), getBuiltInManifest()].map(resolve);
  const resolution =
    known.find(({ status }) => status === 'found') ??
    known.find(({ status }) => status === 'missing-in-season');
  if (resolution) return resolution;

  // The prayer may be newer than this copy of the application.
  const latest = await fetchManifest();
  return latest && resolve(latest);
}

async function loadText(
  kind: TextKind,
  slug: string,
  season: SeasonType,
): Promise<Loaded> {
  try {
    const resolution = await findText(manifest =>
      kind === 'reading'
        ? resolveReading(slug, manifest)
        : resolvePrayer(slug, season, manifest),
    );
    if (resolution?.status === 'found') {
      const entry = await loadEntry(resolution.bundle, resolution.slug);
      return {
        slug,
        season: resolution.bundle === season ? season : null,
        outcome: { status: 'ready', entry },
      };
    }
    if (resolution) {
      return { slug, season, outcome: { status: resolution.status } };
    }
  } catch {
    // Neither stored on this device nor reachable.
  }
  return { slug, season, outcome: { status: 'unavailable' } };
}

/**
 * The text of a public URL in the given season. An open text is replaced only
 * when the slug or its season changes, never by a content update.
 */
export function usePrayerText(
  kind: TextKind,
  slug: string | undefined,
  season: SeasonType | undefined,
): Readonly<{ text: PrayerText; retry: () => void }> {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(count => count + 1), []);

  const outcome = loaded && loaded.slug === slug ? loaded.outcome : null;
  const isCurrent =
    outcome !== null && (loaded.season === null || loaded.season === season);
  const isDone = isCurrent && outcome.status === 'ready';
  const isUnavailable = isCurrent && outcome.status === 'unavailable';

  useEffect(() => {
    if (!slug || !season || isDone) return undefined;

    let isObsolete = false;
    loadText(kind, slug, season).then(result => {
      if (!isObsolete) setLoaded(result);
    });
    return () => {
      isObsolete = true;
    };
  }, [kind, slug, season, attempt, isDone]);

  useEffect(() => {
    if (!isUnavailable) return undefined;

    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [isUnavailable, retry]);

  let text: PrayerText = { status: 'loading' };
  if (outcome?.status === 'ready') {
    text = {
      status: 'ready',
      entry: outcome.entry,
      isSeasonal: loaded.season !== null,
      isOutdated: !isCurrent,
    };
  } else if (isCurrent) {
    text = outcome as Exclude<Outcome, { status: 'ready' }>;
  }

  return { text, retry };
}
