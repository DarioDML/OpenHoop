import { ALGO, CANDIDATE_ALGO, HRV_BEAT_SHARE_PROBES, nightlyHrvV1WithShare, nightlyHrvV2 } from '@openhoop/analytics';
import type { HrvNight, Night, Outcome, Sample } from '@openhoop/analytics';
import type { AlgoSlot, ShadowNumber } from './types';

export interface NightSignalInput {
  samples: Sample[];
  night: Night;
}

export type HrvSlot = AlgoSlot<NightSignalInput, Outcome<HrvNight>>;

export function hrvNumber(outcome: Outcome<HrvNight>): ShadowNumber {
  return outcome.ok ? { value: outcome.value.rmssd, reason: null, features: null } : { value: null, reason: outcome.reason, features: null };
}

export const HRV_SLOT: HrvSlot = {
  metric: 'hrv',
  current: { algo: ALGO.hrv, run: ({ samples, night }) => nightlyHrvV1WithShare(samples, night) },
  candidates: [{ algo: CANDIDATE_ALGO.hrv, run: ({ samples, night }) => nightlyHrvV2(samples, night) }],
  probes: HRV_BEAT_SHARE_PROBES.map((share) => ({
    algo: CANDIDATE_ALGO.hrv,
    probe: `beatShare=${share.toFixed(2)}`,
    run: ({ samples, night }: NightSignalInput) => nightlyHrvV2(samples, night, share),
  })),
  fitted: [],
  valueOf: hrvNumber,
};
