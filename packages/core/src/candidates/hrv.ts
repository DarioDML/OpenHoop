import { ALGO, nightlyHrv } from '@openhoop/analytics';
import type { Night, Outcome, Sample } from '@openhoop/analytics';
import { outcomeNumber } from './types';
import type { AlgoSlot } from './types';

export interface NightSignalInput {
  samples: Sample[];
  night: Night;
}

export type HrvSlot = AlgoSlot<NightSignalInput, Outcome<number>>;

export const HRV_SLOT: HrvSlot = {
  metric: 'hrv',
  current: { algo: ALGO.hrv, run: ({ samples, night }) => nightlyHrv(samples, night) },
  candidates: [],
  probes: [],
  fitted: [],
  valueOf: outcomeNumber,
};
