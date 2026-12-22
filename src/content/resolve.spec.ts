import type { BundleKind, ContentManifest } from 'content/types';
import { resolvePrayer, resolveReading } from 'content/resolve';

const bundle = (kind: BundleKind, slugs: string[]) => ({
  kind,
  url: '',
  sha256: '',
  bytes: 0,
  slugs,
});

const PLAIN = 'poniedzialek-2-w-ciagu-dnia';
const POLISH = 'poniedziałek-2-w-ciagu-dnia';

const manifest: ContentManifest = {
  schema: 1,
  version: '',
  bundles: {
    advent: bundle('season', ['sroda-1-jutrznia', 'both', PLAIN]),
    custom: bundle('custom', ['both', 'święto']),
    lent: bundle('season', ['sroda-1-jutrznia', 'lent-only']),
    ordinary: bundle('season', ['sroda-1-jutrznia', POLISH]),
    'vol-1': bundle('reading', ['epifania']),
    'vol-2': bundle('reading', ['pascha']),
  },
};

describe('resolvePrayer', () => {
  it('finds the same slug in the bundle of each season', () => {
    for (const season of ['advent', 'lent', 'ordinary'] as const) {
      expect(resolvePrayer('sroda-1-jutrznia', season, manifest)).toEqual({
        status: 'found',
        bundle: season,
        slug: 'sroda-1-jutrznia',
      });
    }
  });

  it('prefers a custom prayer in every season', () => {
    for (const season of ['advent', 'pascha'] as const) {
      expect(resolvePrayer('both', season, manifest)).toEqual({
        status: 'found',
        bundle: 'custom',
        slug: 'both',
      });
    }
  });

  it('reports a text missing in the season instead of substituting one', () => {
    const missing = { status: 'missing-in-season' };
    expect(resolvePrayer('lent-only', 'advent', manifest)).toEqual(missing);
    expect(resolvePrayer(PLAIN, 'lent', manifest)).toEqual(missing);
    expect(resolvePrayer('sroda-1-jutrznia', 'pascha', manifest)).toEqual(
      missing,
    );
  });

  it('reports unknown slugs, including readings and object properties', () => {
    for (const slug of ['nope', '', 'epifania', 'constructor', '__proto__']) {
      expect(resolvePrayer(slug, 'advent', manifest)).toEqual({
        status: 'unknown',
      });
    }
  });

  it('accepts decomposed characters', () => {
    expect(
      resolvePrayer('święto'.normalize('NFD'), 'advent', manifest),
    ).toEqual({ status: 'found', bundle: 'custom', slug: 'święto' });
  });

  it('treats both spellings of the Monday office as one', () => {
    for (const slug of [PLAIN, POLISH]) {
      expect(resolvePrayer(slug, 'advent', manifest)).toEqual({
        status: 'found',
        bundle: 'advent',
        slug: PLAIN,
      });
      expect(resolvePrayer(slug, 'ordinary', manifest)).toEqual({
        status: 'found',
        bundle: 'ordinary',
        slug: POLISH,
      });
    }
  });
});

describe('resolveReading', () => {
  it('finds a reading in any volume', () => {
    expect(resolveReading('pascha', manifest)).toEqual({
      status: 'found',
      bundle: 'vol-2',
      slug: 'pascha',
    });
  });

  it('does not find prayers', () => {
    expect(resolveReading('both', manifest)).toEqual({ status: 'unknown' });
  });
});
