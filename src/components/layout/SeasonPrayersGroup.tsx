import { useTemporalState } from 'time';
import LinksGroup from 'components/layout/LinksGroup';

export default function SeasonPrayersGroup({ prayers, isCurrentWeek }) {
  const currentDayOfWeek = useTemporalState()?.dayOfWeek;
  const [groupName, prayersInGroup] = prayers;
  const isToday = isCurrentWeek && groupName === currentDayOfWeek;

  return (
    <LinksGroup
      title={groupName}
      isToday={isToday}
      links={prayersInGroup}
      className="w-36"
    />
  );
}
