import { tanakaMaxHr } from './healthspan';

export const OBSERVED_MAX_WINDOW_S = 60;
export const OBSERVED_MAX_MIN_VALID = 57;
export const OBSERVED_MAX_ABOVE_FORMULA_BPM = 32;
export const OBSERVED_MAX_LIMIT_BPM = 230;

export interface SustainedPeak {
  bpm: number;
  offset: number;
}

export function sustainedPeak(hr: readonly (number | null)[]): SustainedPeak | null {
  let sum = 0;
  let valid = 0;
  let best: SustainedPeak | null = null;
  const add = (h: number | null | undefined, sign: 1 | -1): void => {
    if (h === null || h === undefined || !Number.isFinite(h)) return;
    sum += sign * h;
    valid += sign;
  };
  for (let i = 0; i < hr.length; i++) {
    add(hr[i], 1);
    if (i >= OBSERVED_MAX_WINDOW_S) add(hr[i - OBSERVED_MAX_WINDOW_S], -1);
    if (i < OBSERVED_MAX_WINDOW_S - 1 || valid < OBSERVED_MAX_MIN_VALID) continue;
    const mean = sum / valid;
    if (best === null || mean > best.bpm) best = { bpm: mean, offset: i - OBSERVED_MAX_WINDOW_S + 1 };
  }
  return best;
}

export function sustainedPeakHr(hr: readonly (number | null)[]): number | null {
  return sustainedPeak(hr)?.bpm ?? null;
}

export function plausibleObservedMax(bpm: number, ageYears: number | null): boolean {
  if (!Number.isFinite(bpm) || bpm <= 0 || bpm > OBSERVED_MAX_LIMIT_BPM) return false;
  if (ageYears === null || !Number.isFinite(ageYears)) return true;
  return bpm <= tanakaMaxHr(ageYears) + OBSERVED_MAX_ABOVE_FORMULA_BPM;
}
