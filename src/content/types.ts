import type { SeasonType } from 'calendar/calendar';

/** Bump when the bundle format or the MDX component contract changes. */
export const CONTENT_SCHEMA = 1;

export type BundleKind = 'season' | 'custom' | 'reading';

/** One compiled MDX document. `code` is next-mdx-remote's compiledSource. */
export type ContentEntry = Readonly<{ title: string; code: string }>;

/** Shape of /content/<name>.<hash>.json; entries are keyed by NFC slug. */
export type ContentBundle = Readonly<{
  schema: number;
  name: string;
  entries: Readonly<Record<string, ContentEntry>>;
}>;

export type ManifestBundle = Readonly<{
  kind: BundleKind;
  /** Public URL, e.g. /content/advent.0123456789abcdef.json */
  url: string;
  /** Full lowercase hex SHA-256 of the file bytes. */
  sha256: string;
  bytes: number;
  slugs: readonly string[];
}>;

/** Shape of /content/manifest.json and src/generated/manifest.json. */
export type ContentManifest = Readonly<{
  schema: number;
  /** SHA-256 over the sorted bundle names and hashes. */
  version: string;
  /** Keyed by bundle name: a season, `custom`, or `vol-N`. */
  bundles: Readonly<Record<string, ManifestBundle>>;
}>;

export type SeasonPrayerListItem = Readonly<{
  slug: string;
  ID: number;
  day: string;
  week: number;
  type: string;
  season: SeasonType;
}>;

export type CustomPrayerListItem = Readonly<{
  slug: string;
  title: string;
  type: string;
  date: Readonly<{ ISO: string; formatted: string }> | null;
  recurring: boolean;
}>;

export type ReadingListItem = Readonly<{
  slug: string;
  title: string;
  page: number;
}>;

/** Where a public URL's text comes from for a given season. */
export type ContentResolution =
  | Readonly<{ status: 'found'; bundle: string; slug: string }>
  | Readonly<{ status: 'missing-in-season' }>
  | Readonly<{ status: 'unknown' }>;
