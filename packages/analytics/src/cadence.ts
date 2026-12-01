import { measuredNothing } from './series';
import type { Sample } from './types';

export const STEP_MODULUS = 65_536;
export const STEP_WRAP_MAX = 4_096;
export const CADENCE_BRISK_SPM = 100;
export const CADENCE_VIGOROUS_SPM = 130;

const MINUTE_S = 60;

export function stepDelta(previous: number, current: number): number {
  const delta = current - previous;
  if (delta >= 0) return delta;
  const wrapped = delta + STEP_MODULUS;
  return wrapped <= STEP_WRAP_MAX ? wrapped : current;
}

export type StepSample = Pick<Sample, 't' | 'steps'> & Partial<Pick<Sample, 'hr' | 'state' | 'motionG'>>;

export function minuteCadence(samples: readonly StepSample[], from: number, to: number): (number | null)[] {
  const minutes = Math.max(0, Math.ceil((to - from) / MINUTE_S));
  const out: (number | null)[] = Array.from({ length: minutes }, () => null);
  let previous: number | null = null;
  for (const s of samples) {
    if (measuredNothing(s)) previous = null;
    if (s.steps === null || !Number.isFinite(s.steps)) continue;
    const delta = previous === null ? 0 : stepDelta(previous, s.steps);
    previous = s.steps;
    if (s.t < from || s.t >= to) continue;
    const k = Math.floor((s.t - from) / MINUTE_S);
    out[k] = (out[k] ?? 0) + delta;
  }
  return out;
}

export function cadenceMinutes(cadence: readonly (number | null)[]): { brisk: number; vigorous: number; measured: number } {
  let brisk = 0;
  let vigorous = 0;
  let measured = 0;
  for (const spm of cadence) {
    if (spm === null) continue;
    measured++;
    if (spm >= CADENCE_BRISK_SPM) brisk++;
    if (spm >= CADENCE_VIGOROUS_SPM) vigorous++;
  }
  return { brisk, vigorous, measured };
}
