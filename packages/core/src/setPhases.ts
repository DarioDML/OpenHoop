import { isOneOf } from '@openhoop/protocol/guards';

export const SET_PHASES = ['warmup', 'main', 'dropset', 'cooldown'] as const;
export type SetPhase = (typeof SET_PHASES)[number];
export const DEFAULT_SET_PHASE: SetPhase = 'main';

export function isSetPhase(value: unknown): value is SetPhase {
  return isOneOf(SET_PHASES, value);
}

export function phaseOf(value: unknown): SetPhase {
  return isSetPhase(value) ? value : DEFAULT_SET_PHASE;
}
