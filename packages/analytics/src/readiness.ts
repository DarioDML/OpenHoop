import { DEFAULT_CALIBRATION } from './calibration';
import type { Calibration } from './calibration';
import { ALGO, CANDIDATE_ALGO, fail, succeed } from './types';
import type { Outcome } from './types';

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

function usable(n: ReadinessNight): boolean {
  return Number.isFinite(n.hrv) && n.hrv > 0 && Number.isFinite(n.sleepScore) && Number.isFinite(n.rhr);
}

function scoreFrom(
  history: readonly ReadinessNight[],
  i: { hrv: number; sleepScore: number; rhr: number },
  c: Calibration,
  algo: string,
): Outcome<ReadinessResult> {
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

  return succeed(
    {
      score: Math.min(100, Math.max(0, raw)),
      z,
      calibrating: n < READINESS_V1_CALIBRATING_NIGHTS,
      contributions: { hrv: share(zHrv), sleep: share(zSleep), rhr: share(zRhr) },
    },
    1,
    algo,
  );
}

export function readiness(
  i: { history: readonly ReadinessNight[]; hrv: number; sleepScore: number; rhr: number },
  c: Calibration = DEFAULT_CALIBRATION,
): Outcome<ReadinessResult> {
  if (!usable(i)) return fail('missing-signal', CANDIDATE_ALGO.readinessV1);
  return scoreFrom(i.history.filter(usable), i, c, CANDIDATE_ALGO.readinessV1);
}

export function readinessV2(
  i: { history: readonly ReadinessNight[]; hrv: number; sleepScore: number; rhr: number },
  c: Calibration = DEFAULT_CALIBRATION,
): Outcome<ReadinessResult> {
  if (!usable(i)) return fail('missing-signal', CANDIDATE_ALGO.readiness);
  const kept = i.history.filter((h) => usable(h) && h.flagged !== true);
  return scoreFrom(kept.slice(-READINESS_V2_NIGHTS), i, c, CANDIDATE_ALGO.readiness);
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
export function readinessOwnRange(i: { history: readonly ReadinessNight[]; hrv: number; sleepScore: number; rhr: number }): Outcome<ReadinessResult> {
  if (!usable(i)) return fail('missing-signal', ALGO.readiness);
  const nights = i.history.filter((h) => usable(h) && h.flagged !== true).slice(-READINESS_NIGHTS);
  if (nights.length < READINESS_CALIBRATING_NIGHTS) return fail('needs-history', ALGO.readiness);
  const hrv = usualOf(nights.map((h) => Math.log(h.hrv)), READINESS_MIN_SD.lnHrv);
  const sleep = usualOf(nights.map((h) => h.sleepScore), READINESS_MIN_SD.sleepScore);
  const rhr = usualOf(nights.map((h) => h.rhr), READINESS_MIN_SD.rhr);
  const weighted = (n: Pick<ReadinessNight, 'hrv' | 'sleepScore' | 'rhr'>): Signals => ({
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
  return succeed(
    { score, z, calibrating: false, contributions: { hrv: share(tonight.hrv), sleep: share(tonight.sleep), rhr: share(tonight.rhr) } },
    1,
    ALGO.readiness,
  );
}
