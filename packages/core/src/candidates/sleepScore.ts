import { ALGO, sleepScore } from '@openhoop/analytics';
import type { Calibration, Outcome } from '@openhoop/analytics';
import { outcomeNumber } from './types';
import type { AlgoSlot } from './types';

export interface SleepScoreInput {
  asleepMs: number;
  needMs: number;
  consistency: number | null;
  efficiency: number | null;
  calibration: Calibration;
}

export type SleepScoreSlot = AlgoSlot<SleepScoreInput, Outcome<number>>;

export const SLEEP_SCORE_SLOT: SleepScoreSlot = {
  metric: 'sleepScore',
  current: {
    algo: ALGO.sleepScore,
    run: ({ asleepMs, needMs, consistency, calibration }) => sleepScore({ asleepMs, needMs, consistency }, calibration),
  },
  candidates: [],
  probes: [],
  fitted: [],
  valueOf: outcomeNumber,
};
