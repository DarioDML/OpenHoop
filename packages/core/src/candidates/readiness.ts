import { ALGO, readiness } from '@openhoop/analytics';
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
    run: ({ history, hrv, sleepScore, rhr, calibration }) => readiness({ history, hrv, sleepScore, rhr }, calibration),
  },
  candidates: [],
  probes: [],
  fitted: [],
  valueOf: (outcome) =>
    outcome.ok
      ? { value: outcome.value.score, reason: null, features: { z: outcome.value.z } }
      : { value: null, reason: outcome.reason, features: null },
};
