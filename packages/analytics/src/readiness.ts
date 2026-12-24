import { DEFAULT_CALIBRATION } from './calibration';
import type { Calibration } from './calibration';
import { ALGO, CANDIDATE_ALGO, fail, succeed } from './types';
import type { Outcome, Reason } from './types';

export const READINESS_V1_CALIBRATING_NIGHTS = 3;
export const READINESS_OWN_RHR_NIGHTS = 4;
export const READINESS_V2_NIGHTS = 28;
export const READINESS_CALIBRATING_NIGHTS = 7;
export const READINESS_NIGHTS = 28;
export const READINESS_WEIGHTS = { hrv: 0.5, sleep: 0.15, rhr: 0.35 } as const;
export const READINESS_MIN_SD = { lnHrv: 0.05, sleepScore: 3, rhr: 1 } as const;
export const READINESS_MIN_SPREAD = 0.6;
export const READINESS_USUAL = 50;
export const READINESS_ONE_SD = 67;

/** Complete earlier nights a Readiness calculation needs before its score is shown. */
export function readinessNightsNeeded(algo: string): number {
  return algo === ALGO.readiness ? READINESS_CALIBRATING_NIGHTS : READINESS_V1_CALIBRATING_NIGHTS;
}

export interface ReadinessNight {
  hrv: number;
  sleepScore: number;
  rhr: number;
  flagged?: boolean;
}

export interface ReadinessResult {
  score: number;
  z: number;
  calibrating: boolean;
  contributions: { hrv: number; sleep: number; rhr: number };
}

export interface ReadinessComponent {
  /** Tonight on the scale the method compares: ln ms for HRV, points for sleep, bpm for resting heart rate. */
  value: number;
  /** The usual value on the same scale. */
  mean: number;
  /** Night-to-night SD after its floor; null in the versions that compare without one. */
  sd: number | null;
  /** Distance from usual in SDs, above 0 when it helps the score; null without an SD. */
  z: number | null;
  weight: number;
  /** The part this signal adds to the sum behind the score. */
  weighted: number;
  /** Points this signal moved the score away from a usual night. */
  contribution: number;
}

export interface ReadinessNightsCounted {
  given: number;
  unusable: number;
  flagged: number;
  tooOld: number;
  used: number;
  needed: number;
}

export interface ReadinessBreakdown {
  outcome: Outcome<ReadinessResult>;
  nights: ReadinessNightsCounted;
  components: { hrv: ReadinessComponent; sleep: ReadinessComponent; rhr: ReadinessComponent } | null;
  /** SD of the weighted sum over the nights used; null in the versions without it. */
  spread: number | null;
}

type ReadinessTonight = Pick<ReadinessNight, 'hrv' | 'sleepScore' | 'rhr'>;
type ReadinessHistoryInput = ReadinessTonight & { history: readonly ReadinessNight[] };

function usable(n: ReadinessNight): boolean {
  return Number.isFinite(n.hrv) && n.hrv > 0 && Number.isFinite(n.sleepScore) && Number.isFinite(n.rhr);
}

interface Selection {
  nights: readonly ReadinessNight[];
  counted: ReadinessNightsCounted;
}

function selectNights(history: readonly ReadinessNight[], needed: number, last: number | null, skipFlagged: boolean): Selection {
  const complete = history.filter(usable);
  const kept = skipFlagged ? complete.filter((h) => h.flagged !== true) : complete;
  const nights = last === null ? kept : kept.slice(-last);
  return {
    nights,
    counted: {
      given: history.length,
      unusable: history.length - complete.length,
      flagged: complete.length - kept.length,
      tooOld: kept.length - nights.length,
      used: nights.length,
      needed,
    },
  };
}

function unscored(reason: Reason, algo: string, nights: ReadinessNightsCounted): ReadinessBreakdown {
  return { outcome: fail(reason, algo), nights, components: null, spread: null };
}

function scoreFrom({ nights: history, counted }: Selection, i: ReadinessTonight, c: Calibration, algo: string): ReadinessBreakdown {
  const n = history.length;
  let logSum = 0;
  let sleepSum = 0;
  let rhrSum = 0;
  for (const h of history) {
    logSum += Math.log(h.hrv);
    sleepSum += h.sleepScore;
    rhrSum += h.rhr;
  }
  const base = Math.exp((c.hrvPriorWeight * Math.log(c.hrvPriorMs) + logSum) / (c.hrvPriorWeight + n));
  const sleepRef = n > 0 ? sleepSum / n : i.sleepScore;
  const ownRhr = n >= READINESS_OWN_RHR_NIGHTS;
  const rhrRef = ownRhr ? rhrSum / n : c.rhrReferenceBpm;
  const rhrIn = ownRhr ? i.rhr : i.rhr + c.rhrOffsetBpm;

  const zHrv = c.hrvWeight * Math.log(i.hrv / base);
  const zSleep = (c.sleepWeight * (i.sleepScore - sleepRef)) / 10;
  const zRhr = -c.rhrWeight * (rhrIn - rhrRef);
  const z = zHrv + zSleep + zRhr;
  const raw = 100 * Math.exp(z);
  const share = (zi: number): number => (z === 0 ? 0 : ((raw - 100) * zi) / z);
  const contributions = { hrv: share(zHrv), sleep: share(zSleep), rhr: share(zRhr) };
  const part = (value: number, mean: number, weight: number, weighted: number, contribution: number): ReadinessComponent => ({
    value,
    mean,
    sd: null,
    z: null,
    weight,
    weighted,
    contribution,
  });

  return {
    outcome: succeed({ score: Math.min(100, Math.max(0, raw)), z, calibrating: n < READINESS_V1_CALIBRATING_NIGHTS, contributions }, 1, algo),
    nights: counted,
    components: {
      hrv: part(Math.log(i.hrv), Math.log(base), c.hrvWeight, zHrv, contributions.hrv),
      sleep: part(i.sleepScore, sleepRef, c.sleepWeight / 10, zSleep, contributions.sleep),
      rhr: part(rhrIn, rhrRef, c.rhrWeight, zRhr, contributions.rhr),
    },
    spread: null,
  };
}

export function explainReadinessV1(i: ReadinessHistoryInput, c: Calibration = DEFAULT_CALIBRATION): ReadinessBreakdown {
  const algo = CANDIDATE_ALGO.readinessV1;
  const selection = selectNights(i.history, readinessNightsNeeded(algo), null, false);
  return usable(i) ? scoreFrom(selection, i, c, algo) : unscored('missing-signal', algo, selection.counted);
}

export function readiness(i: ReadinessHistoryInput, c: Calibration = DEFAULT_CALIBRATION): Outcome<ReadinessResult> {
  return explainReadinessV1(i, c).outcome;
}

export function explainReadinessV2(i: ReadinessHistoryInput, c: Calibration = DEFAULT_CALIBRATION): ReadinessBreakdown {
  const algo = CANDIDATE_ALGO.readiness;
  const selection = selectNights(i.history, readinessNightsNeeded(algo), READINESS_V2_NIGHTS, true);
  return usable(i) ? scoreFrom(selection, i, c, algo) : unscored('missing-signal', algo, selection.counted);
}

export function readinessV2(i: ReadinessHistoryInput, c: Calibration = DEFAULT_CALIBRATION): Outcome<ReadinessResult> {
  return explainReadinessV2(i, c).outcome;
}

interface Signals {
  hrv: number;
  sleep: number;
  rhr: number;
}

interface Usual {
  mean: number;
  sd: number;
}

function usualOf(values: readonly number[], minSd: number): Usual {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / (values.length - 1));
  return { mean, sd: Math.max(minSd, sd) };
}

function total(s: Signals): number {
  return s.hrv + s.sleep + s.rhr;
}

/**
 * Readiness against the wearer's own usual nights, OpenHoop's own method (parity C).
 *
 * Usual is the mean and SD of ln HRV, Sleep score and resting heart rate over the last 28 complete nights, unusual
 * nights left out. Tonight's three z values are weighted (HRV 0.5, resting heart rate 0.35, sleep 0.15) and their sum
 * is divided by the SD of the same sum over those nights, so one unit is the wearer's own night-to-night spread. A
 * logistic curve puts a usual night at 50 and one SD above it at 67, where the high band begins, so the medium band is
 * the wearer's normal range of one SD, as for the other vitals. HRV is compared as ln RMSSD because RMSSD is skewed
 * (Plews DJ et al., Sports Med 2013;43(9):773-781). The weights and the SD floors are OpenHoop's own.
 */
export function explainReadinessOwnRange(i: ReadinessHistoryInput): ReadinessBreakdown {
  const { nights, counted } = selectNights(i.history, READINESS_CALIBRATING_NIGHTS, READINESS_NIGHTS, true);
  if (!usable(i)) return unscored('missing-signal', ALGO.readiness, counted);
  if (nights.length < READINESS_CALIBRATING_NIGHTS) return unscored('needs-history', ALGO.readiness, counted);
  const hrv = usualOf(nights.map((h) => Math.log(h.hrv)), READINESS_MIN_SD.lnHrv);
  const sleep = usualOf(nights.map((h) => h.sleepScore), READINESS_MIN_SD.sleepScore);
  const rhr = usualOf(nights.map((h) => h.rhr), READINESS_MIN_SD.rhr);
  const weighted = (n: ReadinessTonight): Signals => ({
    hrv: (READINESS_WEIGHTS.hrv * (Math.log(n.hrv) - hrv.mean)) / hrv.sd,
    sleep: (READINESS_WEIGHTS.sleep * (n.sleepScore - sleep.mean)) / sleep.sd,
    rhr: (READINESS_WEIGHTS.rhr * (rhr.mean - n.rhr)) / rhr.sd,
  });
  const spread = usualOf(nights.map((n) => total(weighted(n))), READINESS_MIN_SPREAD).sd;
  const tonight = weighted(i);
  const z = total(tonight) / spread;
  const slope = Math.log(READINESS_ONE_SD / (100 - READINESS_ONE_SD));
  const score = 100 / (1 + Math.exp(-slope * z));
  const share = (part: number): number => (z === 0 ? 0 : ((score - READINESS_USUAL) * part) / spread / z);
  const contributions = { hrv: share(tonight.hrv), sleep: share(tonight.sleep), rhr: share(tonight.rhr) };
  const part = (key: keyof Signals, value: number, usual: Usual): ReadinessComponent => ({
    value,
    ...usual,
    z: tonight[key] / READINESS_WEIGHTS[key],
    weight: READINESS_WEIGHTS[key],
    weighted: tonight[key],
    contribution: contributions[key],
  });
  return {
    outcome: succeed({ score, z, calibrating: false, contributions }, 1, ALGO.readiness),
    nights: counted,
    components: { hrv: part('hrv', Math.log(i.hrv), hrv), sleep: part('sleep', i.sleepScore, sleep), rhr: part('rhr', i.rhr, rhr) },
    spread,
  };
}

export function readinessOwnRange(i: ReadinessHistoryInput): Outcome<ReadinessResult> {
  return explainReadinessOwnRange(i).outcome;
}
