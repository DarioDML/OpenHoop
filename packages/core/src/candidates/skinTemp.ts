import { ALGO, CANDIDATE_ALGO, skinBaselineCorrected, skinBaselineMedian } from '@openhoop/analytics';
import type { SkinNight } from '@openhoop/analytics';
import { SKIN_BASELINE_MIN_DAYS } from '../thresholds';
import type { AlgoSlot } from './types';

export const SKIN_BASELINE_NIGHTS = 14;

export type { SkinNight };

export interface SkinBaselineInput {
  history: readonly SkinNight[];
  /** Tonight's mean of the second temperature sensor. */
  auxC?: number | null;
}

export type SkinTempSlot = AlgoSlot<SkinBaselineInput, number | null>;

function meanOfLast(history: readonly SkinNight[], count: number, min: number): number | null {
  const values: number[] = [];
  for (let i = history.length - 1; i >= 0 && values.length < count; i--) {
    const value = history[i]?.meanC;
    if (value !== null && value !== undefined) values.push(value);
  }
  if (values.length < min) return null;
  values.reverse();
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export const SKIN_TEMP_SLOT: SkinTempSlot = {
  metric: 'skinTemp',
  current: { algo: ALGO.skinTemp, run: ({ history }) => meanOfLast(history, SKIN_BASELINE_NIGHTS, SKIN_BASELINE_MIN_DAYS) },
  candidates: [
    { algo: CANDIDATE_ALGO.skinTemp, run: ({ history }) => skinBaselineMedian(history) },
    { algo: CANDIDATE_ALGO.skinTempCorrected, run: ({ history, auxC }) => skinBaselineCorrected(history, auxC ?? null) },
  ],
  probes: [],
  fitted: [],
  valueOf: (baseline) => ({ value: baseline, reason: baseline === null ? 'needs-history' : null, features: null }),
};
