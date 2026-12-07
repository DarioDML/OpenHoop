import { normalizeIntervals, plausibleObservedMax, spanProblem, sustainedPeak } from '@openhoop/analytics';
import { bindActivityStore, heartRatePoints } from './activities';
import type { Store } from './store/types';

export const OBSERVED_MAX_KEY = 'hrmax.observed';

export interface ObservedMaxHr {
  bpm: number;
  activityId: number;
  at: number;
}

export function isObservedMaxHr(value: unknown): value is ObservedMaxHr {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return [v['bpm'], v['activityId'], v['at']].every((n) => typeof n === 'number' && Number.isFinite(n));
}

export function parseObservedMaxHr(text: string | null): ObservedMaxHr | null {
  if (text === null) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return isObservedMaxHr(parsed) && plausibleObservedMax(parsed.bpm, null) ? parsed : null;
  } catch {
    return null;
  }
}

export function nextObservedMax(stored: ObservedMaxHr | null, found: ObservedMaxHr | null, full: boolean): ObservedMaxHr | null {
  if (full) return found;
  if (found === null || (stored !== null && found.bpm <= stored.bpm)) return stored;
  return found;
}

export interface ObservedMaxUpdate {
  next: ObservedMaxHr | null;
  write: boolean;
  changed: boolean;
}

export function observedMaxUpdate(stored: ObservedMaxHr | null, found: ObservedMaxHr | null, full: boolean): ObservedMaxUpdate {
  const next = nextObservedMax(stored, found, full);
  const same = JSON.stringify(stored) === JSON.stringify(next);
  return { next, write: full || !same, changed: stored?.bpm !== next?.bpm };
}

export async function observedMaxHr(store: Store, deviceId: number, ageYears: number | null, since?: number): Promise<ObservedMaxHr | null> {
  let best: ObservedMaxHr | null = null;
  for (const activity of await bindActivityStore(store.driver).list(deviceId)) {
    if (activity.deletedAt !== null || spanProblem(activity.start, activity.end) !== null) continue;
    if (since !== undefined && activity.end < since) continue;
    const paused = normalizeIntervals(activity.paused);
    const hr: (number | null)[] = Array.from({ length: activity.end - activity.start }, () => null);
    for (const point of heartRatePoints(await store.samplesBetween(deviceId, activity.start, activity.end))) {
      if (point.t < activity.start || point.t >= activity.end) continue;
      if (paused.some((p) => point.t >= p.start && point.t < p.end)) continue;
      hr[point.t - activity.start] = point.hr;
    }
    const peak = sustainedPeak(hr);
    if (peak === null || !plausibleObservedMax(peak.bpm, ageYears)) continue;
    const bpm = Math.floor(peak.bpm);
    if (best === null || bpm > best.bpm) best = { bpm, activityId: activity.id, at: activity.start + peak.offset };
  }
  return best;
}
