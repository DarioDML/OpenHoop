import { DEFAULT_CALIBRATION } from './calibration';
import type { Calibration } from './calibration';
import { ALGO, fail, succeed } from './types';
import type { Outcome, Sample } from './types';

export const CONSISTENCY_NIGHTS = 4;
export const CONSISTENCY_MIN_NIGHTS = 2;
export const CONSISTENCY_MINUTES_PER_POINT = 1.8;

const DAY_S = 86_400;
const DAY_MIN = 1440;

export function debtMs(needMs: number, asleepMs: number, c: Calibration = DEFAULT_CALIBRATION): number {
  return Math.max(0, Math.min(c.debtCapMs, Math.floor(c.debtFactorLow * (needMs - asleepMs))));
}

export const SLEEP_BANK_NIGHTS = 14;
export const SLEEP_BANK_TAU_NIGHTS = 4;
export const SLEEP_BANK_CAP_S = 36_000;
export const SLEEP_BANK_MIN_NIGHTS = 7;

export function sleepBankS(nights: readonly { needS: number | null; asleepS: number | null }[]): Outcome<number> {
  let known = 0;
  let bank = 0;
  nights.slice(0, SLEEP_BANK_NIGHTS).forEach((n, i) => {
    if (n.needS === null || n.asleepS === null || !Number.isFinite(n.needS) || !Number.isFinite(n.asleepS)) return;
    known++;
    bank += Math.exp(-(i + 1) / SLEEP_BANK_TAU_NIGHTS) * Math.max(0, n.needS - n.asleepS);
  });
  if (known < SLEEP_BANK_MIN_NIGHTS) return fail('needs-history', ALGO.sleepBank);
  return succeed(Math.min(SLEEP_BANK_CAP_S, bank), known / SLEEP_BANK_NIGHTS, ALGO.sleepBank);
}

export const HR_DIP_MIN_AWAKE_S = 14_400;

interface Span {
  start: number;
  end: number;
}

function inside(spans: readonly Span[], t: number): boolean {
  return spans.some((s) => t >= s.start && t < s.end);
}

function meanHr(samples: readonly Sample[], keep: (t: number) => boolean): { mean: number | null; count: number } {
  let sum = 0;
  let count = 0;
  for (const s of samples) {
    if (s.hr === null || !keep(s.t)) continue;
    sum += s.hr;
    count++;
  }
  return { mean: count > 0 ? sum / count : null, count };
}

export function awakeMeanHr(samples: readonly Sample[], sleepSpans: readonly Span[], from: number, to: number): number | null {
  const { mean, count } = meanHr(samples, (t) => t >= from && t < to && !inside(sleepSpans, t));
  return count >= HR_DIP_MIN_AWAKE_S ? mean : null;
}

export function sleepMeanHr(samples: readonly Sample[], sleepSpans: readonly Span[]): number | null {
  return meanHr(samples, (t) => inside(sleepSpans, t)).mean;
}

export function heartRateDip(nightMeanHr: number | null, awakeMeanHr: number | null): Outcome<number> {
  if (nightMeanHr === null) return fail('no-sleep', ALGO.hrDip);
  if (awakeMeanHr === null || awakeMeanHr <= 0) return fail('low-coverage', ALGO.hrDip);
  return succeed(((awakeMeanHr - nightMeanHr) / awakeMeanHr) * 100, 1, ALGO.hrDip);
}

function strainNeedCurveMs(load: number, c: Calibration): number {
  return c.strainNeedScaleMs * load ** c.strainNeedExponent * Math.exp(c.strainNeedRate * load);
}

/** The curve steepens with Load; past `strainNeedLinearFromLoad` it goes on in a straight line, so a very hard day does not ask for hours of extra sleep. */
export function strainNeedMs(load: number, c: Calibration = DEFAULT_CALIBRATION): number {
  const l = Math.max(0, load);
  const knee = c.strainNeedLinearFromLoad;
  if (l <= knee) return strainNeedCurveMs(l, c);
  return strainNeedCurveMs(knee, c) + c.strainNeedLinearMsPerLoad * (l - knee);
}

export function sleepNeedMs(i: { debtMs: number; load: number; napMs: number }, c: Calibration = DEFAULT_CALIBRATION): number {
  return Math.max(0, c.sleepBaselineMs + i.debtMs + strainNeedMs(i.load, c) - i.napMs);
}

function clockMinutes(t: number, tzOffsetS: number): number {
  return ((((t + tzOffsetS) % DAY_S) + DAY_S) % DAY_S) / 60;
}

function meanAbsoluteDeviation(clock: number[]): number {
  const ref = clock[0] ?? 0;
  const unwrapped = clock.map((x) => {
    let d = x - ref;
    if (d >= DAY_MIN / 2) d -= DAY_MIN;
    if (d < -DAY_MIN / 2) d += DAY_MIN;
    return d;
  });
  const mean = unwrapped.reduce((a, b) => a + b, 0) / unwrapped.length;
  return unwrapped.reduce((a, b) => a + Math.abs(b - mean), 0) / unwrapped.length;
}

export interface ConsistencyNight {
  onset: number;
  offset: number;
  onsetTzS: number;
  offsetTzS: number;
}

/** Compares local clock times, so a trip or a clock change does not count as irregular. */
export function sleepConsistency(nights: readonly ConsistencyNight[]): Outcome<number> {
  const recent = nights
    .filter((n) => Number.isFinite(n.onset) && Number.isFinite(n.offset))
    .sort((a, b) => a.onset - b.onset)
    .slice(-CONSISTENCY_NIGHTS);
  if (recent.length < CONSISTENCY_MIN_NIGHTS) return fail('needs-history', ALGO.sleepConsistency);
  const mad =
    (meanAbsoluteDeviation(recent.map((n) => clockMinutes(n.onset, n.onsetTzS))) +
      meanAbsoluteDeviation(recent.map((n) => clockMinutes(n.offset, n.offsetTzS)))) /
    2;
  const score = Math.min(100, Math.max(0, 100 - mad / CONSISTENCY_MINUTES_PER_POINT));
  return succeed(score, recent.length / CONSISTENCY_NIGHTS, ALGO.sleepConsistency);
}

export const SLEEP_EFFICIENCY_GOOD = 85;

export function sleepEfficiencyPct(asleepS: number | null, inBedS: number | null, stageWakeS: number | null, windowS: number | null): number | null {
  if (inBedS === null || inBedS <= 0) return null;
  const asleep = stageWakeS === null || windowS === null || asleepS === null ? asleepS : Math.min(asleepS, windowS - stageWakeS);
  if (asleep === null) return null;
  return Math.min(100, Math.max(0, Math.round((asleep / inBedS) * 100)));
}

export function sleepScoreRaw(i: { asleepMs: number; needMs: number; consistency: number | null }, c: Calibration = DEFAULT_CALIBRATION): number | null {
  if (!Number.isFinite(i.needMs) || i.needMs <= 0 || !Number.isFinite(i.asleepMs) || i.asleepMs <= 0) return null;
  const consistency = i.consistency ?? c.sleepScoreConsistencyNeutral;
  return (
    c.sleepScoreIntercept -
    c.sleepScoreRatioWeight * (i.asleepMs / i.needMs) ** c.sleepScoreRatioExponent +
    c.sleepScoreConsistencyWeight * (consistency - c.sleepScoreConsistencyNeutral)
  );
}

export function sleepScore(
  i: { asleepMs: number; needMs: number; consistency: number | null },
  c: Calibration = DEFAULT_CALIBRATION,
): Outcome<number> {
  if (!Number.isFinite(i.needMs) || i.needMs <= 0 || !Number.isFinite(i.asleepMs)) return fail('no-data', ALGO.sleepScore);
  if (i.asleepMs <= 0) return fail('no-sleep', ALGO.sleepScore);
  const raw = sleepScoreRaw(i, c) ?? 0;
  return succeed(Math.min(100, Math.max(0, raw)), 1, ALGO.sleepScore);
}
