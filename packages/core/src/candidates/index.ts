import type { Profile } from '@openhoop/analytics';
import type { AlgoChoices } from '../algoChoices';
import { HRV_SLOT } from './hrv';
import type { HrvSlot } from './hrv';
import { LOAD_SLOT } from './load';
import type { LoadSlot } from './load';
import { MAX_HR_SLOT } from './maxHr';
import type { MaxHrSlot } from './maxHr';
import { READINESS_SLOT } from './readiness';
import type { ReadinessSlot } from './readiness';
import { RESPIRATORY_SLOT } from './respiratory';
import type { RespiratorySlot } from './respiratory';
import { RESTING_HR_SLOT } from './restingHr';
import type { RestingHrSlot } from './restingHr';
import { SKIN_TEMP_SLOT } from './skinTemp';
import type { SkinTempSlot } from './skinTemp';
import { SLEEP_SCORE_SLOT } from './sleepScore';
import type { SleepScoreSlot } from './sleepScore';
import { STAGES_SLOT } from './stages';
import type { StagesSlot } from './stages';
import type { AlgoSlot, AlgoVersion, CandidateMetric, FirstDiffers } from './types';

export * from './types';
export * from './hrv';
export * from './restingHr';
export * from './respiratory';
export * from './skinTemp';
export * from './readiness';
export * from './sleepScore';
export * from './maxHr';
export * from './load';
export * from './stages';

export interface Slots {
  hrv: HrvSlot;
  restingHr: RestingHrSlot;
  respiratory: RespiratorySlot;
  skinTemp: SkinTempSlot;
  readiness: ReadinessSlot;
  sleepScore: SleepScoreSlot;
  maxHr: MaxHrSlot;
  load: LoadSlot;
  stages: StagesSlot;
}

export const SLOTS: Slots = {
  hrv: HRV_SLOT,
  restingHr: RESTING_HR_SLOT,
  respiratory: RESPIRATORY_SLOT,
  skinTemp: SKIN_TEMP_SLOT,
  readiness: READINESS_SLOT,
  sleepScore: SLEEP_SCORE_SLOT,
  maxHr: MAX_HR_SLOT,
  load: LOAD_SLOT,
  stages: STAGES_SLOT,
};

export type ActiveVersions = { [K in keyof Slots]: Slots[K]['current'] };

function choose<I, O, B>(slot: AlgoSlot<I, O, B>, algo: string | undefined): AlgoVersion<I, O, B> {
  return slot.candidates.find((c) => c.algo === algo) ?? slot.current;
}

export function activeVersions(slots: Slots, choices: AlgoChoices): ActiveVersions {
  return {
    hrv: choose(slots.hrv, choices.hrv),
    restingHr: choose(slots.restingHr, choices.restingHr),
    respiratory: choose(slots.respiratory, choices.respiratory),
    skinTemp: choose(slots.skinTemp, choices.skinTemp),
    readiness: choose(slots.readiness, choices.readiness),
    sleepScore: choose(slots.sleepScore, choices.sleepScore),
    maxHr: choose(slots.maxHr, choices.maxHr),
    load: choose(slots.load, choices.load),
    stages: choose(slots.stages, choices.stages),
  };
}

export function alternativesOf(slots: Slots, metric: CandidateMetric): readonly string[] {
  return slots[metric].candidates.map((c) => c.algo);
}

export function maxHrFor(profile: Profile, year: number, choices: AlgoChoices, slots: Slots = SLOTS): number {
  return choose(slots.maxHr, choices.maxHr).run({ profile, year });
}

export function loadAlgoFor(choices: AlgoChoices, slots: Slots = SLOTS): string {
  return choose(slots.load, choices.load).algo;
}

export function firstDiffers(slots: Slots, metric: CandidateMetric, algo: string): FirstDiffers {
  const candidates: readonly AlgoVersion<never, unknown>[] = slots[metric].candidates;
  return candidates.find((c) => c.algo === algo)?.firstDiffers ?? { kind: 'any-night' };
}
