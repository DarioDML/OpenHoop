import { DEFAULT_CALIBRATION } from './calibration';
import type { Calibration } from './calibration';
import { ALGO, CANDIDATE_ALGO, fail, succeed } from './types';
import type { Outcome } from './types';

export const READINESS_CALIBRATING_NIGHTS = 3;
export const READINESS_OWN_RHR_NIGHTS = 4;
export const READINESS_V2_NIGHTS = 28;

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
      calibrating: n < READINESS_CALIBRATING_NIGHTS,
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
  if (!usable(i)) return fail('missing-signal', ALGO.readiness);
  return scoreFrom(i.history.filter(usable), i, c, ALGO.readiness);
}

export function readinessV2(
  i: { history: readonly ReadinessNight[]; hrv: number; sleepScore: number; rhr: number },
  c: Calibration = DEFAULT_CALIBRATION,
): Outcome<ReadinessResult> {
  if (!usable(i)) return fail('missing-signal', CANDIDATE_ALGO.readiness);
  const kept = i.history.filter((h) => usable(h) && h.flagged !== true);
  return scoreFrom(kept.slice(-READINESS_V2_NIGHTS), i, c, CANDIDATE_ALGO.readiness);
}
