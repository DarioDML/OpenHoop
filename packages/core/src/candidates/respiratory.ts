import { ALGO, respiratoryRate } from '@openhoop/analytics';
import type { Outcome } from '@openhoop/analytics';
import type { NightSignalInput } from './hrv';
import { outcomeNumber } from './types';
import type { AlgoSlot } from './types';

export type RespiratorySlot = AlgoSlot<NightSignalInput, Outcome<number>>;

export const RESPIRATORY_SLOT: RespiratorySlot = {
  metric: 'respiratory',
  current: { algo: ALGO.respiratory, run: ({ samples, night }) => respiratoryRate(samples, night) },
  candidates: [],
  probes: [],
  fitted: [],
  valueOf: outcomeNumber,
};
