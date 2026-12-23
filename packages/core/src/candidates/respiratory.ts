import { ALGO, CANDIDATE_ALGO, respiratoryRate, respiratoryRateV2 } from '@openhoop/analytics';
import type { Outcome, RespiratoryNight } from '@openhoop/analytics';
import type { NightSignalInput } from './hrv';
import type { AlgoSlot, ShadowNumber } from './types';

export type RespiratorySlot = AlgoSlot<NightSignalInput, Outcome<RespiratoryNight>>;

function respiratoryNumber(outcome: Outcome<RespiratoryNight>): ShadowNumber {
  return outcome.ok ? { value: outcome.value.perMin, reason: null, features: null } : { value: null, reason: outcome.reason, features: null };
}

export const RESPIRATORY_SLOT: RespiratorySlot = {
  metric: 'respiratory',
  current: { algo: ALGO.respiratory, run: ({ samples, night }) => respiratoryRate(samples, night) },
  candidates: [{ algo: CANDIDATE_ALGO.respiratory, run: ({ samples, night }) => respiratoryRateV2(samples, night) }],
  probes: [{ algo: CANDIDATE_ALGO.respiratory, probe: 'peakGate=off', run: ({ samples, night }) => respiratoryRateV2(samples, night, 0) }],
  fitted: [],
  valueOf: respiratoryNumber,
};
