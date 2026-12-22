import type { SeasonType } from 'calendar/calendar';
import type {
  BundleKind,
  ContentManifest,
  ContentResolution,
} from 'content/types';

// Two spellings of one office; seasons differ in which one they use.
const ALIASES: Readonly<Record<string, string>> = {
  'poniedzialek-2-w-ciagu-dnia': 'poniedziałek-2-w-ciagu-dnia',
  'poniedziałek-2-w-ciagu-dnia': 'poniedzialek-2-w-ciagu-dnia',
};

function getSpellings(slug: string): string[] {
  const normalized = slug.normalize('NFC');
  const alias = ALIASES[normalized];
  return alias ? [normalized, alias] : [normalized];
}

function findIn(
  bundle: string,
  spellings: string[],
  manifest: ContentManifest,
): ContentResolution | null {
  const slugs = manifest.bundles[bundle]?.slugs ?? [];
  const slug = spellings.find(spelling => slugs.includes(spelling));
  return slug === undefined ? null : { status: 'found', bundle, slug };
}

function findInKind(
  kind: BundleKind,
  spellings: string[],
  manifest: ContentManifest,
): ContentResolution | null {
  for (const name of Object.keys(manifest.bundles)) {
    if (manifest.bundles[name].kind === kind) {
      const found = findIn(name, spellings, manifest);
      if (found) return found;
    }
  }
  return null;
}

/** Custom prayers win over seasonal ones; another season is never used. */
export function resolvePrayer(
  slug: string,
  season: SeasonType,
  manifest: ContentManifest,
): ContentResolution {
  const spellings = getSpellings(slug);
  const found =
    findIn('custom', spellings, manifest) ??
    findIn(season, spellings, manifest);
  if (found) return found;

  return findInKind('season', spellings, manifest)
    ? { status: 'missing-in-season' }
    : { status: 'unknown' };
}

export function resolveReading(
  slug: string,
  manifest: ContentManifest,
): ContentResolution {
  return (
    findInKind('reading', [slug.normalize('NFC')], manifest) ?? {
      status: 'unknown',
    }
  );
}
