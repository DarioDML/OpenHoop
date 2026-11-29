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

export interface OffNightCheck {
  signal: OffNightSignal;
  value: number | null;
  centre: number | null;
  spread: number | null;
  z: number | null;
}

export interface OffNightResult {
  flagged: boolean;
  level: OffNightLevel;
  run: number;
  signals: readonly { signal: OffNightSignal; z: number }[];
  checks: readonly OffNightCheck[];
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

function usualOf(values: readonly number[], floor: number): { centre: number; spread: number } | null {
  if (values.length < OFF_NIGHT_MIN_NIGHTS) return null;
  const centre = median(values);
  if (centre === null) return null;
  const mad = median(values.map((x) => Math.abs(x - centre)));
  if (mad === null) return null;
  return { centre, spread: Math.max(MAD_TO_SD * mad, floor) };
}

function runOf(history: readonly OffNightHistory[]): number {
  let run = 1;
  for (let i = history.length - 1; i >= 0 && history[i]?.flagged === true; i--) run++;
  return run;
}

function levelOf(history: readonly OffNightHistory[]): OffNightLevel {
  if (history[history.length - 1]?.flagged === true) return 'repeat';
  return history.slice(-OFF_NIGHT_QUIET_NIGHTS).some((h) => h.flagged) ? 'quiet' : 'first';
}

export function offNight(tonight: OffNightValues, history: readonly OffNightHistory[]): Outcome<OffNightResult> {
  if (history.length < OFF_NIGHT_BASELINE_NIGHTS) return fail('needs-history', ALGO.offNight);
  const baseline = history.slice(-OFF_NIGHT_BASELINE_NIGHTS).filter((h) => !h.flagged);
  let present = 0;
  let counted = 0;
  const signals: { signal: OffNightSignal; z: number }[] = [];
  const checks: OffNightCheck[] = [];
  for (const rule of RULES) {
    const value = rule.read(tonight);
    const values: number[] = [];
    for (const h of baseline) {
      const v = rule.read(h);
      if (v !== null) values.push(v);
    }
    const usual = usualOf(values, OFF_NIGHT_MIN_SD[rule.signal]);
    const z = value === null || usual === null ? null : (value - usual.centre) / usual.spread;
    checks.push({ signal: rule.signal, value, centre: usual?.centre ?? null, spread: usual?.spread ?? null, z });
    if (value !== null) present++;
    if (z === null) continue;
    counted++;
    if (rule.rising ? z > OFF_NIGHT_Z : z < -OFF_NIGHT_Z) signals.push({ signal: rule.signal, z });
  }
  if (counted < OFF_NIGHT_MIN_SIGNALS) return fail(present < OFF_NIGHT_MIN_SIGNALS ? 'missing-signal' : 'needs-history', ALGO.offNight);
  const flagged = signals.length >= OFF_NIGHT_MIN_SIGNALS;
  return succeed({ flagged, level: flagged ? levelOf(history) : 'none', run: flagged ? runOf(history) : 0, signals, checks }, counted / RULES.length, ALGO.offNight);
}
