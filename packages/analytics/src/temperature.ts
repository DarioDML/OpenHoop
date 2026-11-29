import { median, nightGuard, nightSeconds, periodSlices, sortedUnique } from './series';
import { ALGO, fail, succeed } from './types';
import type { Night, Outcome, Sample } from './types';

export const SKIN_TEMP_MIN_COVERAGE = 0.5;
export const SKIN_V2_NIGHTS = 28;
export const SKIN_V2_MIN_NIGHTS = 3;

export interface SkinNight {
  meanC: number | null;
  flagged?: boolean;
}

export function nightlySkinTemp(
  samples: Sample[],
  night: Night,
  baselineC: number | null,
): Outcome<{ meanC: number; deviationC: number | null }> {
  const guard = nightGuard(samples, night);
  if (guard !== null) return fail(guard, ALGO.skinTemp);
  const inside = periodSlices(sortedUnique(samples), night).flat();
  if (inside.length === 0) return fail('no-data', ALGO.skinTemp);
  let sum = 0;
  let count = 0;
  for (const s of inside) {
    if (s.skinTempC === null || !Number.isFinite(s.skinTempC)) continue;
    sum += s.skinTempC;
    count++;
  }
  if (count === 0) return fail('missing-signal', ALGO.skinTemp);
  const coverage = count / nightSeconds(night);
  if (coverage < SKIN_TEMP_MIN_COVERAGE) return fail('low-coverage', ALGO.skinTemp);
  const meanC = sum / count;
  return succeed({ meanC, deviationC: baselineC === null ? null : meanC - baselineC }, coverage, ALGO.skinTemp);
}

export function skinBaselineMedian(history: readonly SkinNight[]): number | null {
  const values: number[] = [];
  for (const night of history.slice(-SKIN_V2_NIGHTS)) {
    if (night.flagged !== true && night.meanC !== null && Number.isFinite(night.meanC)) values.push(night.meanC);
  }
  return values.length < SKIN_V2_MIN_NIGHTS ? null : median(values);
}
