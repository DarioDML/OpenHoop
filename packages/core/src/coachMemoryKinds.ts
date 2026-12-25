import { isOneOf } from '@openhoop/protocol/guards';

export const COACH_MEMORY_KINDS = ['note', 'profile', 'avoid', 'correction'] as const;
export type CoachMemoryKind = (typeof COACH_MEMORY_KINDS)[number];

export const COACH_MEMORY_LIMITS: Readonly<Record<CoachMemoryKind, number>> = {
  note: 50,
  correction: 50,
  profile: 20,
  avoid: 20,
};

export function isCoachMemoryKind(value: unknown): value is CoachMemoryKind {
  return isOneOf(COACH_MEMORY_KINDS, value);
}
