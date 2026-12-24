import { ALGO, CANDIDATE_ALGO, classifyStages, classifyStagesV3 } from '@openhoop/analytics';
import type { Outcome, Sample, StageSpan, StagedNight } from '@openhoop/analytics';
import type { AlgoSlot, ShadowNumber } from './types';

export interface StagesInput {
  samples: readonly Sample[];
  spans: readonly StageSpan[];
}

export type StagesSlot = AlgoSlot<StagesInput, Outcome<StagedNight>>;

export function restorativeShare(outcome: Outcome<StagedNight>): ShadowNumber {
  if (!outcome.ok) return { value: null, reason: outcome.reason, features: null };
  const { light, deep, rem } = outcome.value.totals;
  const asleep = light + deep + rem;
  return asleep > 0 ? { value: ((deep + rem) / asleep) * 100, reason: null, features: null } : { value: null, reason: 'no-sleep', features: null };
}

export const STAGES_SLOT: StagesSlot = {
  metric: 'stages',
  current: { algo: ALGO.stages, run: ({ samples, spans }) => classifyStagesV3(samples, spans) },
  candidates: [{ algo: CANDIDATE_ALGO.stagesV2, run: ({ samples, spans }) => classifyStages(samples, spans) }],
  probes: [],
  fitted: [],
  valueOf: restorativeShare,
};
