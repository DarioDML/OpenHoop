import { ALGO, CANDIDATE_ALGO, effectiveMaxHr } from '@openhoop/analytics';
import type { Profile } from '@openhoop/analytics';
import type { AlgoSlot, AlgoVersion } from './types';

export interface MaxHrInput {
  profile: Profile;
  year: number;
}

export type MaxHrSlot = AlgoSlot<MaxHrInput, number>;

function hasExplicitMax(profile: Profile): boolean {
  return profile.maxHr !== null && Number.isFinite(profile.maxHr) && profile.maxHr > 0;
}

export const MAX_HR_OBSERVED: AlgoVersion<MaxHrInput, number> = {
  algo: CANDIDATE_ALGO.maxHr,
  firstDiffers: { kind: 'observed-max' },
  run: ({ profile, year }) => {
    const formula = effectiveMaxHr(profile, year);
    const observed = profile.observedMaxHr;
    if (hasExplicitMax(profile) || observed === null || observed === undefined || !Number.isFinite(observed)) return formula;
    return Math.max(formula, observed);
  },
};

export const MAX_HR_SLOT: MaxHrSlot = {
  metric: 'maxHr',
  current: { algo: ALGO.maxHr, run: ({ profile, year }) => effectiveMaxHr(profile, year) },
  candidates: [MAX_HR_OBSERVED],
  probes: [],
  fitted: [],
  valueOf: (maxHr) => ({ value: maxHr, reason: null, features: { maxHr } }),
};
