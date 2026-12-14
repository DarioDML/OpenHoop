import type { HeartRateBroadcastState } from '@openhoop/core';

export type HrBroadcastState = HeartRateBroadcastState;

export function hrBroadcastKey(deviceId: number): string {
  return `hrBroadcast.${deviceId}`;
}

export function parseHrBroadcast(raw: string | null): HrBroadcastState | null {
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const { on, at, reported } = parsed as Record<string, unknown>;
  if (typeof on !== 'boolean' || typeof at !== 'number' || !Number.isFinite(at) || at <= 0) return null;
  return { on, at, ...(reported === true ? { reported } : {}) };
}

export function serializeHrBroadcast(state: HrBroadcastState): string {
  return JSON.stringify({ on: state.on, at: state.at, reported: state.reported });
}

/**
 * What live heart rate does with the standard service when the band stays silent.
 * - leave: OpenHoop switched it on itself, so there is nothing to switch.
 * - keep-on: the band says it is on. Switch it on again in case that byte is wrong, and never off afterwards.
 * - borrow: switch it on and off again when live stops.
 */
export type LiveBroadcastPlan = 'leave' | 'keep-on' | 'borrow';

export function liveBroadcastPlan(state: HrBroadcastState | null): LiveBroadcastPlan {
  if (state === null || !state.on) return 'borrow';
  return state.reported === true ? 'keep-on' : 'leave';
}
