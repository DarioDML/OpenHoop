import { useMemo } from 'react';

import { achievements, levelOf, lifetimeStats, type LevelInfo, type Lifetime } from '@/data/activityDerived';
import { useAppData } from '@/data/context';
import { streaks, type Streaks } from '@/data/profileSummary';

export interface ProfileStats {
  stats: Lifetime;
  level: LevelInfo;
  runs: Streaks;
}

export function useProfileStats(): ProfileStats {
  const { days, activities } = useAppData();
  return useMemo(() => ({ stats: lifetimeStats(days, activities), level: levelOf(achievements(days, activities)), runs: streaks(days) }), [days, activities]);
}
