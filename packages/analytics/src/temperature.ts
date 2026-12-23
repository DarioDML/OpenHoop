import { median, nightGuard, nightSeconds, periodSlices, sortedUnique } from './series';
import { ALGO, CANDIDATE_ALGO, fail, succeed } from './types';
import type { Night, Outcome, Sample } from './types';

export const SKIN_TEMP_MIN_COVERAGE = 0.5;
export const SKIN_V2_NIGHTS = 28;
export const SKIN_V2_MIN_NIGHTS = 3;
export const SKIN_V3_NIGHTS = 28;
export const SKIN_V3_MIN_NIGHTS = 7;
const SKIN_V3_RIDGE_C2 = 0.1;
const AUX_MIN_SHARE = 0.9;

export interface SkinNight {
  meanC: number | null;
  /** Night mean of the band's second temperature sensor over the same seconds. */
  auxC?: number | null;
  flagged?: boolean;
}

export function nightlySkinTemp(
  samples: Sample[],
  night: Night,
  baselineC: number | null,
): Outcome<{ meanC: number; deviationC: number | null; auxC: number | null }> {
  const guard = nightGuard(samples, night);
  if (guard !== null) return fail(guard, ALGO.skinTemp);
  const inside = periodSlices(sortedUnique(samples), night).flat();
  if (inside.length === 0) return fail('no-data', ALGO.skinTemp);
  let sum = 0;
  let count = 0;
  let auxSum = 0;
  let auxCount = 0;
  for (const s of inside) {
    if (s.skinTempC === null || !Number.isFinite(s.skinTempC)) continue;
    sum += s.skinTempC;
    count++;
    if (s.auxTempC === null || s.auxTempC === undefined || !Number.isFinite(s.auxTempC)) continue;
    auxSum += s.auxTempC;
    auxCount++;
  }
  if (count === 0) return fail('missing-signal', ALGO.skinTemp);
  const coverage = count / nightSeconds(night);
  if (coverage < SKIN_TEMP_MIN_COVERAGE) return fail('low-coverage', ALGO.skinTemp);
  const meanC = sum / count;
  const auxC = auxCount >= AUX_MIN_SHARE * count ? auxSum / auxCount : null;
  return succeed({ meanC, deviationC: baselineC === null ? null : meanC - baselineC, auxC }, coverage, ALGO.skinTemp);
}

export function skinBaselineMedian(history: readonly SkinNight[]): number | null {
  const values: number[] = [];
  for (const night of history.slice(-SKIN_V2_NIGHTS)) {
    if (night.flagged !== true && night.meanC !== null && Number.isFinite(night.meanC)) values.push(night.meanC);
  }
  return values.length < SKIN_V2_MIN_NIGHTS ? null : median(values);
}

/** Whether a skin temperature calculation needs the band's second temperature sensor. */
export function usesSecondSensor(algo: string): boolean {
  return algo === CANDIDATE_ALGO.skinTempCorrected;
}

/** The nights the corrected baseline is fitted on: the last 28, unusual ones left out, with both sensors. */
export function skinNightsWithBoth(history: readonly SkinNight[]): { meanC: number; auxC: number }[] {
  const nights: { meanC: number; auxC: number }[] = [];
  for (const { meanC, auxC, flagged } of history.slice(-SKIN_V3_NIGHTS)) {
    if (flagged === true || meanC === null || auxC === null || auxC === undefined) continue;
    if (Number.isFinite(meanC) && Number.isFinite(auxC)) nights.push({ meanC, auxC });
  }
  return nights;
}

/**
 * The skin temperature to expect at tonight's second-sensor temperature: a straight line through the wearer's own nights.
 * The slope stays between 0 and 1, and the small ridge keeps it near 0 while the second sensor has hardly varied.
 */
export function skinBaselineCorrected(history: readonly SkinNight[], auxC: number | null): number | null {
  if (auxC === null || !Number.isFinite(auxC)) return null;
  const nights = skinNightsWithBoth(history);
  if (nights.length < SKIN_V3_MIN_NIGHTS) return null;
  const meanSkin = nights.reduce((a, n) => a + n.meanC, 0) / nights.length;
  const meanAux = nights.reduce((a, n) => a + n.auxC, 0) / nights.length;
  let covariance = 0;
  let variance = 0;
  for (const n of nights) {
    covariance += (n.auxC - meanAux) * (n.meanC - meanSkin);
    variance += (n.auxC - meanAux) ** 2;
  }
  const slope = Math.min(1, Math.max(0, covariance / (variance + SKIN_V3_RIDGE_C2)));
  return meanSkin + slope * (auxC - meanAux);
}
