import { useDateQuery } from 'time';
import type { CalendarDataType } from 'utils/date';
import { formatCalendarNotes } from 'utils/text';
import { copy } from 'consts/copy';
import cx from 'classnames';
import StyledLink from './StyledLink';

export function ExtendedInfo({ data }: { data: CalendarDataType }) {
  const [intro, linkToReadings] = copy.sundayReadings.split('[HTML]');

  const dateQuery = useDateQuery();

  const { passages, holidays, season } = data;
  const linksTitle = data.linksTitle ?? copy.linksTitle;
  const linksToDisplay = [
    ...(data.links ?? []),
    ...(season === 'lent' && data.dayOfWeek === 'piątek'
      ? [
          { name: 'Droga krzyżowa klasyczna', slug: 'droga-krzyzowa' },
          { name: 'Droga krzyżowa biblijna', slug: 'droga-krzyzowa-biblijna' },
        ]
      : []),
    ...(season === 'easter'
      ? [
          { name: 'Droga Światła', slug: 'droga-swiatla' },
          {
            name: 'Litania do Chrystusa Zmartwychwstałego',
            slug: 'litania-zmartwychwstanie',
          },
        ]
      : []),
    ...(holidays?.length > 0
      ? [
          {
            name: 'Iubilate Domino',
            slug: season === 'lent' ? 'iubilate-domino-opp' : 'iubilate-domino',
          },
        ]
      : []),
  ];
  const notesToDisplay = [
    ...(data.notes ?? []),
    ...(data.isFastingDay ? [copy.fastDay] : []),
  ];
  const hasLinks = linksToDisplay.length > 0;

  return (
    <div className="font-light text-sm">
      <div
        className={cx('mt-2 ', {
          'extended-info': hasLinks,
        })}
      >
        <ul style={{ minWidth: 120 }}>
          {passages?.map((passage, index) => (
            <li key={index}>
              {Array.isArray(passage) ? (
                passage.map((p, i) => (
                  <span key={i}>
                    <StyledLink
                      href={`https://wbiblii.pl/szukaj/${p}`}
                      name={p}
                      internal={false}
                    />
                    {i < passage.length - 1 && ' albo '}
                  </span>
                ))
              ) : (
                <StyledLink
                  href={`https://wbiblii.pl/szukaj/${passage}`}
                  name={passage}
                  internal={false}
                />
              )}
            </li>
          ))}
        </ul>
        {hasLinks && (
          <ul className="'mt-2 border-l-1 border-gray-50 pl-4 mb-1">
            <div>{formatCalendarNotes(linksTitle)}</div>
            {linksToDisplay.map((link, index) => (
              <li key={index}>
                <StyledLink
                  name={link.name}
                  href={`/${link.slug}${dateQuery}`}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
      {data.dayOfWeek === 'niedziela' && (
        <div className="mt-1">
          {intro}{' '}
          <span className="font-medium">
            <StyledLink
              name={linkToReadings}
              href="https://starokatolicy.eu/czytania-liturgiczne/"
            />
          </span>
        </div>
      )}
      <ul className="mt-1 'mt-2">
        {notesToDisplay.map((note, index) => (
          <li key={index}>{formatCalendarNotes(note)}</li>
        ))}
      </ul>
    </div>
  );
}
