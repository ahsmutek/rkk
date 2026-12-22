import { useSyncExternalStore } from 'react';
import { getSnapshot, subscribe } from './temporalStore';
import type { TemporalState } from './temporalState';

const getServerSnapshot = () => null;

/** null = not known yet (server and hydration render): show nothing dated. */
export const useTemporalState = (): TemporalState | null =>
  useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

/** Query string that carries the selected ?date over to an internal link. */
export const useDateQuery = (): string => {
  const explicitDate = useTemporalState()?.explicitDate;

  return explicitDate ? `?date=${explicitDate}` : '';
};
