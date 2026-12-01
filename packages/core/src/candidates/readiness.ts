import { ALGO, CANDIDATE_ALGO, readiness, readinessOwnRange, readinessV2 } from '@openhoop/analytics';
import type { Calibration, Outcome, ReadinessNight, ReadinessResult } from '@openhoop/analytics';
import type { AlgoSlot } from './types';

export interface ReadinessInput {
  history: readonly ReadinessNight[];
  hrv: number;
  sleepScore: number;
  rhr: number;
  calibration: Calibration;
}

export type ReadinessSlot = AlgoSlot<ReadinessInput, Outcome<ReadinessResult>>;

export const READINESS_SLOT: ReadinessSlot = {
  metric: 'readiness',
  current: {
    algo: ALGO.readiness,
    run: ({ history, hrv, sleepScore, rhr }) => readinessOwnRange({ history, hrv, sleepScore, rhr }),
  },
  candidates: [
    {
      algo: CANDIDATE_ALGO.readinessV1,
      run: ({ history, hrv, sleepScore, rhr, calibration }) => readiness({ history, hrv, sleepScore, rhr }, calibration),
    },
    {
      algo: CANDIDATE_ALGO.readiness,
      run: ({ history, hrv, sleepScore, rhr, calibration }) => readinessV2({ history, hrv, sleepScore, rhr }, calibration),
    },
  ],
  probes: [],
  fitted: [],
  valueOf: (outcome) =>
    outcome.ok
      ? { value: outcome.value.score, reason: null, features: { z: outcome.value.z } }
      : { value: null, reason: outcome.reason, features: null },
};
