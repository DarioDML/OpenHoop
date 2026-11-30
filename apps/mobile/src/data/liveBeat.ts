import type { LiveState } from './types';

export const RR_HOLD_MS = 10_000;

/** The band leaves R-R out of most packets, so a recent interval stays until it is too old to describe the current pulse. */
export function nextLive(previous: LiveState, heartRate: number, rrMs: readonly number[], nowMs: number): LiveState {
  const dayLoad = previous.dayLoad ?? null;
  const fresh = rrMs[rrMs.length - 1];
  if (fresh !== undefined) return { active: true, heartRate, lastRrMs: fresh, lastRrAt: nowMs, updatedAt: nowMs, dayLoad };
  const at = previous.lastRrAt ?? null;
  const held = at !== null && nowMs - at <= RR_HOLD_MS;
  return { active: true, heartRate, lastRrMs: held ? previous.lastRrMs : null, lastRrAt: held ? at : null, updatedAt: nowMs, dayLoad };
}
