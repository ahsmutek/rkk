import React from 'react';
import { useTemporalState } from 'time';

type WeeklyRotationType = Readonly<{
  children: React.ReactNode[];
}>;

export const WeeklyRotation = ({ children }: WeeklyRotationType) => {
  const temporal = useTemporalState();
  if (!temporal) return null;

  return <>{children[temporal.rotationIndex % children.length]}</>;
};
