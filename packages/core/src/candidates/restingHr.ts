import { ALGO, restingHr } from '@openhoop/analytics';
import type { Outcome } from '@openhoop/analytics';
import type { NightSignalInput } from './hrv';
import { outcomeNumber } from './types';
import type { AlgoSlot } from './types';

export type RestingHrSlot = AlgoSlot<NightSignalInput, Outcome<number>>;

export const RESTING_HR_SLOT: RestingHrSlot = {
  metric: 'restingHr',
  current: { algo: ALGO.restingHr, run: ({ samples, night }) => restingHr(samples, night) },
  candidates: [],
  probes: [],
  fitted: [],
  valueOf: outcomeNumber,
};
