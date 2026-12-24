import { ALGO, CANDIDATE_ALGO, SLEEP_EFFICIENCY_GOOD, explainSleepScore, sleepScoreRaw } from '@openhoop/analytics';
import type { Calibration, Outcome, SleepScoreBreakdown } from '@openhoop/analytics';
import { explained, outcomeNumber } from './types';
import type { AlgoSlot, FitRow, FittedVersion } from './types';

export interface SleepScoreInput {
  asleepMs: number;
  needMs: number;
  consistency: number | null;
  efficiency: number | null;
  calibration: Calibration;
}

export type SleepScoreSlot = AlgoSlot<SleepScoreInput, Outcome<number>, SleepScoreBreakdown>;

export const SLEEP_SCORE_FIT_MIN_ROWS = 10;

function fitEfficiencyWeight(rows: readonly FitRow[]): { w: number } | null {
  if (rows.length < SLEEP_SCORE_FIT_MIN_ROWS) return null;
  let cross = 0;
  let square = 0;
  for (const { features, reference } of rows) {
    const base = features['base'];
    const eff = features['eff'];
    if (base === undefined || eff === undefined) continue;
    cross += eff * (reference - base);
    square += eff * eff;
  }
  return square === 0 ? null : { w: cross / square };
}

export const SLEEP_SCORE_EFFICIENCY: FittedVersion<SleepScoreInput> = {
  algo: CANDIDATE_ALGO.sleepScore,
  features: ({ asleepMs, needMs, consistency, efficiency, calibration }) => {
    const base = sleepScoreRaw({ asleepMs, needMs, consistency }, calibration);
    return base === null || efficiency === null ? null : { base, eff: efficiency - SLEEP_EFFICIENCY_GOOD };
  },
  fit: fitEfficiencyWeight,
  predict: (features, params) => {
    const base = features['base'];
    const eff = features['eff'];
    const w = params['w'];
    if (base === undefined || eff === undefined || w === undefined) return null;
    return Math.min(100, Math.max(0, base + w * eff));
  },
};

export const SLEEP_SCORE_SLOT: SleepScoreSlot = {
  metric: 'sleepScore',
  current: explained(ALGO.sleepScore, ({ asleepMs, needMs, consistency, calibration }) => explainSleepScore({ asleepMs, needMs, consistency }, calibration)),
  candidates: [],
  probes: [],
  fitted: [SLEEP_SCORE_EFFICIENCY],
  valueOf: outcomeNumber,
};
