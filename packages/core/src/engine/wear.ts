import { measuredNothing } from '@openhoop/analytics';
import type { Sample } from '@openhoop/analytics';

export type WearPhase = 'on' | 'off';

export interface WearChange {
  t: number;
  phase: WearPhase;
}

export function wornSeconds(changes: readonly WearChange[], from: number, to: number): { wornS: number; knownS: number } | null {
  let wornS = 0;
  let knownS = 0;
  let seen = false;
  for (let i = 0; i < changes.length; i++) {
    const change = changes[i];
    if (change === undefined || change.t >= to) break;
    seen = true;
    const next = changes[i + 1]?.t ?? Number.POSITIVE_INFINITY;
    const span = Math.min(next, to) - Math.max(change.t, from);
    if (span <= 0) continue;
    knownS += span;
    if (change.phase === 'on') wornS += span;
  }
  return seen ? { wornS, knownS } : null;
}

/** Seconds in which the wear detector said worn while the skin sensor showed the band was not on a wrist. */
export function emptyWornSeconds(changes: readonly WearChange[], samples: readonly Sample[]): number {
  const phase = phaseAt(changes);
  let seconds = 0;
  for (const s of samples) if (measuredNothing(s) && phase(s.t) === 'on') seconds++;
  return seconds;
}

export function phaseAt(changes: readonly WearChange[]): (t: number) => WearPhase | null {
  let i = -1;
  return (t) => {
    if (i >= 0 && (changes[i]?.t ?? 0) > t) i = -1;
    while (i + 1 < changes.length && (changes[i + 1]?.t ?? Number.POSITIVE_INFINITY) <= t) i++;
    return i >= 0 ? (changes[i]?.phase ?? null) : null;
  };
}
