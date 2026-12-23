import type { ActivityRow, DayRecord, LabResult, StrengthSession } from '@openhoop/core';

import { LOAD_DAY_MIN, READINESS_HIGH, currentRun } from './activityDerived';
import { ageGap, currentBodyAge, type AgeGap } from './bodyAgeDerived';
import { visibleReadiness } from './derived';
import type { Profile } from './types';

export type BodyAgeSummary = { kind: 'value'; value: number; ageYears: number | null; gap: AgeGap | null; source: 'labs' | 'effective' } | { kind: 'missing'; reason: 'noAge' | 'tooFew' };

export function bodyAgeSummary(days: readonly DayRecord[], labResults: readonly LabResult[], profile: Profile, sessions: readonly StrengthSession[], activities: readonly ActivityRow[], today: string): BodyAgeSummary {
  const headline = currentBodyAge({ days, profile, sessions, activities, today, labResults });
  if (headline.kind === 'age') return { kind: 'value', value: headline.age, ageYears: headline.ownAge, gap: ageGap(headline), source: headline.source === 'pheno' ? 'labs' : 'effective' };
  return { kind: 'missing', reason: headline.reason === 'no-age' ? 'noAge' : 'tooFew' };
}

export const SLEEP_STREAK_MIN = 70;
export const READY_STREAK_MIN = READINESS_HIGH;

export interface Streaks {
  loadDays: number;
  highReadiness: number;
  sleepScore: number;
}

export function streaks(days: readonly DayRecord[]): Streaks {
  return {
    loadDays: currentRun(
      days,
      (d) => {
        const value = d.load.value ?? d.loadSoFar ?? null;
        return value === null ? null : value >= LOAD_DAY_MIN;
      },
      true,
    ),
    highReadiness: currentRun(days, (d) => {
      const value = visibleReadiness(d).value;
      return value === null ? null : value >= READY_STREAK_MIN;
    }),
    sleepScore: currentRun(days, (d) => {
      const value = d.sleep.score.value;
      return value === null ? null : value >= SLEEP_STREAK_MIN;
    }),
  };
}
