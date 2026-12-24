import { measuredNothing } from '@openhoop/analytics';
import type { Interval, Sample } from '@openhoop/analytics';

export type WearPhase = 'on' | 'off';

export interface WearChange {
  t: number;
  phase: WearPhase;
}

/** From this long without readings the band was empty or its data is lost, so a last "worn" event says nothing about that time. */
const READING_GAP_MIN_S = 300;

export function readingGaps(samples: readonly Pick<Sample, 't'>[], from: number, to: number): Interval[] {
  const gaps: Interval[] = [];
  let start = from;
  const close = (end: number): void => {
    if (end - start >= READING_GAP_MIN_S) gaps.push({ start, end });
  };
  for (const { t } of samples) {
    close(t);
    start = t + 1;
  }
  close(to);
  return gaps;
}

function overlapS(gaps: readonly Interval[], from: number, to: number): number {
  return gaps.reduce((sum, gap) => sum + Math.max(0, Math.min(gap.end, to) - Math.max(gap.start, from)), 0);
}

export function wornSeconds(changes: readonly WearChange[], from: number, to: number, gaps: readonly Interval[] = []): { wornS: number; knownS: number } | null {
  let wornS = 0;
  let knownS = 0;
  let seen = false;
  for (let i = 0; i < changes.length; i++) {
    const change = changes[i];
    if (change === undefined || change.t >= to) break;
    seen = true;
    const next = changes[i + 1]?.t ?? Number.POSITIVE_INFINITY;
    const start = Math.max(change.t, from);
    const end = Math.min(next, to);
    const span = end - start - (change.phase === 'on' ? overlapS(gaps, start, end) : 0);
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
