import { ALGO, CANDIDATE_ALGO, explainReadinessOwnRange, explainReadinessV1, explainReadinessV2 } from '@openhoop/analytics';
import type { Calibration, Outcome, ReadinessBreakdown, ReadinessNight, ReadinessResult } from '@openhoop/analytics';
import { explained } from './types';
import type { AlgoSlot } from './types';

export interface ReadinessInput {
  history: readonly ReadinessNight[];
  hrv: number;
  sleepScore: number;
  rhr: number;
  calibration: Calibration;
}

export type ReadinessSlot = AlgoSlot<ReadinessInput, Outcome<ReadinessResult>, ReadinessBreakdown>;

export const READINESS_SLOT: ReadinessSlot = {
  metric: 'readiness',
  current: explained(ALGO.readiness, (input) => explainReadinessOwnRange(input)),
  candidates: [
    explained(CANDIDATE_ALGO.readinessV1, (input) => explainReadinessV1(input, input.calibration)),
    explained(CANDIDATE_ALGO.readiness, (input) => explainReadinessV2(input, input.calibration)),
  ],
  probes: [],
  fitted: [],
  valueOf: (outcome) =>
    outcome.ok
      ? { value: outcome.value.score, reason: null, features: { z: outcome.value.z } }
      : { value: null, reason: outcome.reason, features: null },
};
