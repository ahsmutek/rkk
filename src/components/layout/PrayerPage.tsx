import { useEffect, useMemo } from 'react';
import cx from 'classnames';
import { useRouter } from 'next/router';
import { MDXRemote } from 'next-mdx-remote';
import GoBackButton from 'components/layout/GoBackButton';
import Layout from 'components/layout/Layout';
import { LoadingNotice } from 'components/layout/LoadingNotice';
import { OfflineNotice } from 'components/layout/OfflineNotice';
import {
  Header,
  Section,
  List,
  ListItem,
  Intercessions,
} from 'components/mdxOverrides';
import * as Components from 'components/prayers';
import StyledLink from 'components/layout/StyledLink';
import { usePrayerText } from 'components/layout/usePrayerText';
import type { TextKind } from 'components/layout/usePrayerText';
import copy from 'consts/copy';
import { useTemporalState } from 'time';
import { useInitialScroll } from 'utils/useInitialScroll';
import { useWakeLock } from 'utils/useWakeLock';

type ComponentElementMap = Record<string, JSX.Element>;

const components = {
  h1: Header,
  h2: Section,
  ol: List,
  ul: Intercessions,
  li: ListItem,
  Intercessions,
  StyledLink,
  Section,
  List,
  ListItem,
  ...Components,
} as unknown as ComponentElementMap;

/** The page of one prayer or reading; its slug comes from the URL. */
export default function PrayerPage({ kind }: Readonly<{ kind: TextKind }>) {
  useWakeLock();
  const router = useRouter();
  const temporal = useTemporalState();
  const slug = router.isReady ? (router.query.slug as string) : undefined;
  const { text, retry } = usePrayerText(kind, slug, temporal?.season);

  const calendar = temporal?.calendarDay;
  // MDXRemote rebuilds the whole prayer whenever it gets a new scope object.
  const scope = useMemo(() => ({ calendar }), [calendar]);

  useInitialScroll(slug, text.status === 'ready');

  const isUnknown = text.status === 'unknown';
  useEffect(() => {
    if (isUnknown) router.replace('/');
    // The router object changes on every navigation; redirect only once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isUnknown]);

  if (isUnknown) return null;

  const isReady = text.status === 'ready';
  const isOutdated = isReady && text.isOutdated;
  const isOutsideCalendar =
    isReady && !isOutdated && text.isSeasonal && calendar === null;

  return (
    <Layout title={(isReady && !isOutdated && text.entry.title) || undefined}>
      {isOutsideCalendar && <p className="mb-4">{copy.notToday}</p>}
      {/* An outdated text stays in place, unseen, to keep the scroll position. */}
      <div
        className={cx('relative whitespace-pre-line', {
          invisible: isOutdated,
        })}
      >
        <div className="md:absolute top-0 right-0 mb-4">
          <GoBackButton />
        </div>
        {text.status === 'loading' && (
          <LoadingNotice key={slug} className="md:mr-32" />
        )}
        {isOutdated && (
          <div className="visible absolute inset-0">
            <LoadingNotice className="sticky top-4" />
          </div>
        )}
        {isReady && (
          <MDXRemote
            compiledSource={text.entry.code}
            components={components}
            scope={scope}
          />
        )}
        {text.status === 'missing-in-season' && (
          <p className="md:mr-32">{copy.missingInSeason}</p>
        )}
        {text.status === 'unavailable' && <OfflineNotice onRetry={retry} />}
      </div>
      {isReady && (
        <div className="section">
          <GoBackButton />
        </div>
      )}
    </Layout>
  );
}
