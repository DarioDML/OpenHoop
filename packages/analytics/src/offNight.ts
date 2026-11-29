import { median } from './series';
import { ALGO, fail, succeed } from './types';
import type { Outcome } from './types';

export const OFF_NIGHT_BASELINE_NIGHTS = 28;
export const OFF_NIGHT_MIN_NIGHTS = 14;
export const OFF_NIGHT_Z = 2;
export const OFF_NIGHT_MIN_SIGNALS = 2;
export const OFF_NIGHT_QUIET_NIGHTS = 7;
export const OFF_NIGHT_MIN_SD = { restingHr: 1, respiratory: 0.3, skinTemp: 0.1, lnRmssd: 0.05 } as const;

const MAD_TO_SD = 1.4826;

export type OffNightSignal = 'restingHr' | 'respiratory' | 'skinTemp' | 'lnRmssd';
export type OffNightLevel = 'none' | 'first' | 'repeat' | 'quiet';

export interface OffNightValues {
  restingHr: number | null;
  respiratory: number | null;
  skinTempC: number | null;
  hrvMs: number | null;
}

export interface OffNightHistory extends OffNightValues {
  flagged: boolean;
}

export interface OffNightResult {
  flagged: boolean;
  level: OffNightLevel;
  signals: readonly { signal: OffNightSignal; z: number }[];
}

interface SignalRule {
  signal: OffNightSignal;
  read(v: OffNightValues): number | null;
  rising: boolean;
}

const finite = (x: number | null): number | null => (x !== null && Number.isFinite(x) ? x : null);

const RULES: readonly SignalRule[] = [
  { signal: 'restingHr', read: (v) => finite(v.restingHr), rising: true },
  { signal: 'respiratory', read: (v) => finite(v.respiratory), rising: true },
  { signal: 'skinTemp', read: (v) => finite(v.skinTempC), rising: true },
  { signal: 'lnRmssd', read: (v) => (v.hrvMs !== null && Number.isFinite(v.hrvMs) && v.hrvMs > 0 ? Math.log(v.hrvMs) : null), rising: false },
];

function robustZ(tonight: number, values: readonly number[], floor: number): number | null {
  const centre = median(values);
  if (centre === null) return null;
  const mad = median(values.map((x) => Math.abs(x - centre)));
  if (mad === null) return null;
  return (tonight - centre) / Math.max(MAD_TO_SD * mad, floor);
}

function levelOf(history: readonly OffNightHistory[]): OffNightLevel {
  if (history[history.length - 1]?.flagged === true) return 'repeat';
  return history.slice(-OFF_NIGHT_QUIET_NIGHTS).some((h) => h.flagged) ? 'quiet' : 'first';
}

export function offNight(tonight: OffNightValues, history: readonly OffNightHistory[]): Outcome<OffNightResult> {
  const baseline = history.slice(-OFF_NIGHT_BASELINE_NIGHTS).filter((h) => !h.flagged);
  let present = 0;
  let counted = 0;
  const signals: { signal: OffNightSignal; z: number }[] = [];
  for (const rule of RULES) {
    const value = rule.read(tonight);
    if (value === null) continue;
    present++;
    const values: number[] = [];
    for (const h of baseline) {
      const v = rule.read(h);
      if (v !== null) values.push(v);
    }
    if (values.length < OFF_NIGHT_MIN_NIGHTS) continue;
    const z = robustZ(value, values, OFF_NIGHT_MIN_SD[rule.signal]);
    if (z === null) continue;
    counted++;
    if (rule.rising ? z > OFF_NIGHT_Z : z < -OFF_NIGHT_Z) signals.push({ signal: rule.signal, z });
  }
  if (counted < OFF_NIGHT_MIN_SIGNALS) return fail(present < OFF_NIGHT_MIN_SIGNALS ? 'missing-signal' : 'needs-history', ALGO.offNight);
  const flagged = signals.length >= OFF_NIGHT_MIN_SIGNALS;
  return succeed({ flagged, level: flagged ? levelOf(history) : 'none', signals }, counted / RULES.length, ALGO.offNight);
}
