import StyledLink from 'components/layout/StyledLink';
import { copy } from 'consts/copy';
import type { ReadingListItem } from 'content/types';

type PropsType = Readonly<{
  readings: readonly ReadingListItem[];
}>;

export function ReadingsList({ readings }: PropsType) {
  return (
    <>
      <h3 className="font-semibold text-lg mb-4 mt-6 md:mt-8">
        {copy.readingsHeadline}
      </h3>
      {readings.map(reading => (
        <div key={reading.slug}>
          <StyledLink
            internal
            name={reading.title}
            href={`/czytania/${reading.slug}`}
          />
        </div>
      ))}
    </>
  );
}
