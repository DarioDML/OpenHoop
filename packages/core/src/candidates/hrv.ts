import { ALGO, CANDIDATE_ALGO, HRV_BEAT_SHARE_PROBES, explainHrvV1, explainHrvV2, nightlyHrvV2 } from '@openhoop/analytics';
import type { HrvBreakdown, HrvNight, Night, Outcome, Sample } from '@openhoop/analytics';
import { explained } from './types';
import type { AlgoSlot, ShadowNumber } from './types';

export interface NightSignalInput {
  samples: Sample[];
  night: Night;
}

export type HrvSlot = AlgoSlot<NightSignalInput, Outcome<HrvNight>, HrvBreakdown>;

export function hrvNumber(outcome: Outcome<HrvNight>): ShadowNumber {
  return outcome.ok ? { value: outcome.value.rmssd, reason: null, features: null } : { value: null, reason: outcome.reason, features: null };
}

export const HRV_SLOT: HrvSlot = {
  metric: 'hrv',
  current: explained(ALGO.hrv, ({ samples, night }) => explainHrvV2(samples, night)),
  candidates: [explained(CANDIDATE_ALGO.hrvV1, ({ samples, night }) => explainHrvV1(samples, night))],
  probes: HRV_BEAT_SHARE_PROBES.map((share) => ({
    algo: ALGO.hrv,
    probe: `beatShare=${share.toFixed(2)}`,
    run: ({ samples, night }: NightSignalInput) => nightlyHrvV2(samples, night, share),
  })),
  fitted: [],
  valueOf: hrvNumber,
};
