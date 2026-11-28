import { ALGO, effectiveMaxHr } from '@openhoop/analytics';
import type { Profile } from '@openhoop/analytics';
import type { AlgoSlot } from './types';

export interface MaxHrInput {
  profile: Profile;
  year: number;
}

export type MaxHrSlot = AlgoSlot<MaxHrInput, number>;

export const MAX_HR_SLOT: MaxHrSlot = {
  metric: 'maxHr',
  current: { algo: ALGO.maxHr, run: ({ profile, year }) => effectiveMaxHr(profile, year) },
  candidates: [],
  probes: [],
  fitted: [],
  valueOf: (maxHr) => ({ value: maxHr, reason: null, features: { maxHr } }),
};
