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

export interface SleepBankNight {
  /** 0 is tonight, 1 the night before. */
  nightsAgo: number;
  shortS: number;
  weight: number;
  contributionS: number;
}

export interface SleepBankBreakdown {
  outcome: Outcome<number>;
  nights: readonly SleepBankNight[];
  neededNights: number;
}

export function explainSleepBank(nights: readonly { needS: number | null; asleepS: number | null }[]): SleepBankBreakdown {
  const counted: SleepBankNight[] = [];
  let bank = 0;
  nights.slice(0, SLEEP_BANK_NIGHTS).forEach((n, i) => {
    if (n.needS === null || n.asleepS === null || !Number.isFinite(n.needS) || !Number.isFinite(n.asleepS)) return;
    const weight = Math.exp(-(i + 1) / SLEEP_BANK_TAU_NIGHTS);
    const shortS = Math.max(0, n.needS - n.asleepS);
    const contributionS = weight * shortS;
    counted.push({ nightsAgo: i, shortS, weight, contributionS });
    bank += contributionS;
  });
  return {
    outcome:
      counted.length < SLEEP_BANK_MIN_NIGHTS
        ? fail('needs-history', ALGO.sleepBank)
        : succeed(Math.min(SLEEP_BANK_CAP_S, bank), counted.length / SLEEP_BANK_NIGHTS, ALGO.sleepBank),
    nights: counted,
    neededNights: SLEEP_BANK_MIN_NIGHTS,
  };
}

export function sleepBankS(nights: readonly { needS: number | null; asleepS: number | null }[]): Outcome<number> {
  return explainSleepBank(nights).outcome;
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

export interface SleepNeedBreakdown {
  totalMs: number;
  baselineMs: number;
  debtMs: number;
  strainMs: number;
  napMs: number;
  load: number;
}

export function explainSleepNeed(i: { debtMs: number; load: number; napMs: number }, c: Calibration = DEFAULT_CALIBRATION): SleepNeedBreakdown {
  const strainMs = strainNeedMs(i.load, c);
  return {
    totalMs: Math.max(0, c.sleepBaselineMs + i.debtMs + strainMs - i.napMs),
    baselineMs: c.sleepBaselineMs,
    debtMs: i.debtMs,
    strainMs,
    napMs: i.napMs,
    load: i.load,
  };
}

export function sleepNeedMs(i: { debtMs: number; load: number; napMs: number }, c: Calibration = DEFAULT_CALIBRATION): number {
  return explainSleepNeed(i, c).totalMs;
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

export interface SleepConsistencyBreakdown {
  outcome: Outcome<number>;
  nights: readonly ConsistencyNight[];
  neededNights: number;
  /** Mean absolute deviation of the clock times, in minutes; null with too few nights. */
  onsetDeviationMin: number | null;
  offsetDeviationMin: number | null;
}

/** Compares local clock times, so a trip or a clock change does not count as irregular. */
export function explainSleepConsistency(nights: readonly ConsistencyNight[]): SleepConsistencyBreakdown {
  const recent = nights
    .filter((n) => Number.isFinite(n.onset) && Number.isFinite(n.offset))
    .sort((a, b) => a.onset - b.onset)
    .slice(-CONSISTENCY_NIGHTS);
  const base = { nights: recent, neededNights: CONSISTENCY_MIN_NIGHTS };
  if (recent.length < CONSISTENCY_MIN_NIGHTS) {
    return { ...base, outcome: fail('needs-history', ALGO.sleepConsistency), onsetDeviationMin: null, offsetDeviationMin: null };
  }
  const onsetDeviationMin = meanAbsoluteDeviation(recent.map((n) => clockMinutes(n.onset, n.onsetTzS)));
  const offsetDeviationMin = meanAbsoluteDeviation(recent.map((n) => clockMinutes(n.offset, n.offsetTzS)));
  const mad = (onsetDeviationMin + offsetDeviationMin) / 2;
  const score = Math.min(100, Math.max(0, 100 - mad / CONSISTENCY_MINUTES_PER_POINT));
  return { ...base, outcome: succeed(score, recent.length / CONSISTENCY_NIGHTS, ALGO.sleepConsistency), onsetDeviationMin, offsetDeviationMin };
}

export function sleepConsistency(nights: readonly ConsistencyNight[]): Outcome<number> {
  return explainSleepConsistency(nights).outcome;
}

export const SLEEP_EFFICIENCY_GOOD = 85;

export function sleepEfficiencyPct(asleepS: number | null, inBedS: number | null, stageWakeS: number | null, windowS: number | null): number | null {
  if (inBedS === null || inBedS <= 0) return null;
  const asleep = stageWakeS === null || windowS === null || asleepS === null ? asleepS : Math.min(asleepS, windowS - stageWakeS);
  if (asleep === null) return null;
  return Math.min(100, Math.max(0, Math.round((asleep / inBedS) * 100)));
}

export interface SleepScoreParts {
  /** Share of the need that was slept. */
  ratio: number;
  /** Null when unknown: the score then uses the neutral value. */
  consistency: number | null;
  intercept: number;
  /** Points taken off for the share of the need that was slept. */
  ratioPenalty: number;
  consistencyPoints: number;
  /** The score before it is limited to 0-100. */
  raw: number;
}

export interface SleepScoreBreakdown {
  outcome: Outcome<number>;
  parts: SleepScoreParts | null;
}

function sleepScoreParts(i: { asleepMs: number; needMs: number; consistency: number | null }, c: Calibration): SleepScoreParts | null {
  if (!Number.isFinite(i.needMs) || i.needMs <= 0 || !Number.isFinite(i.asleepMs) || i.asleepMs <= 0) return null;
  const consistency = i.consistency ?? c.sleepScoreConsistencyNeutral;
  const ratio = i.asleepMs / i.needMs;
  const intercept = c.sleepScoreIntercept;
  const ratioPenalty = c.sleepScoreRatioWeight * ratio ** c.sleepScoreRatioExponent;
  const consistencyPoints = c.sleepScoreConsistencyWeight * (consistency - c.sleepScoreConsistencyNeutral);
  return { ratio, consistency: i.consistency, intercept, ratioPenalty, consistencyPoints, raw: intercept - ratioPenalty + consistencyPoints };
}

export function sleepScoreRaw(i: { asleepMs: number; needMs: number; consistency: number | null }, c: Calibration = DEFAULT_CALIBRATION): number | null {
  return sleepScoreParts(i, c)?.raw ?? null;
}

/**
 * The share of the need that the Sleep score model turns into `score`, at the given consistency: the inverse of
 * score = intercept - weight * ratio^exponent + consistencyWeight * (consistency - neutral).
 * Null when the score sits above what any amount of sleep can reach at that consistency.
 */
export function ratioForScore(score: number, consistency: number | null, c: Calibration = DEFAULT_CALIBRATION): number | null {
  const ceiling = c.sleepScoreIntercept + c.sleepScoreConsistencyWeight * ((consistency ?? c.sleepScoreConsistencyNeutral) - c.sleepScoreConsistencyNeutral);
  const gap = ceiling - score;
  if (!Number.isFinite(gap) || gap <= 0) return null;
  return (gap / c.sleepScoreRatioWeight) ** (1 / c.sleepScoreRatioExponent);
}

export function explainSleepScore(
  i: { asleepMs: number; needMs: number; consistency: number | null },
  c: Calibration = DEFAULT_CALIBRATION,
): SleepScoreBreakdown {
  const parts = sleepScoreParts(i, c);
  if (!Number.isFinite(i.needMs) || i.needMs <= 0 || !Number.isFinite(i.asleepMs)) return { outcome: fail('no-data', ALGO.sleepScore), parts };
  if (i.asleepMs <= 0) return { outcome: fail('no-sleep', ALGO.sleepScore), parts };
  const raw = parts?.raw ?? 0;
  return { outcome: succeed(Math.min(100, Math.max(0, raw)), 1, ALGO.sleepScore), parts };
}

export function sleepScore(
  i: { asleepMs: number; needMs: number; consistency: number | null },
  c: Calibration = DEFAULT_CALIBRATION,
): Outcome<number> {
  return explainSleepScore(i, c).outcome;
}
