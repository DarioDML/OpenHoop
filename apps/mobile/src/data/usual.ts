import type { Baseline, RangeStatus } from './derived';
import { rangeStatus } from './derived';

export const USUAL_LEFT = 0.3;
export const USUAL_WIDTH = 0.4;
const DOT_MIN = 0.04;
const DOT_MAX = 0.96;

/** Below this share of the night a value still shows, with the share next to it. */
export const PARTLY_MEASURED_BELOW = 0.6;

export interface UsualRange {
  low: number;
  high: number;
}

export function usualPosition(value: number, usual: UsualRange): number {
  const span = usual.high - usual.low;
  if (span <= 0) return value < usual.low ? DOT_MIN : value > usual.high ? DOT_MAX : USUAL_LEFT + USUAL_WIDTH / 2;
  const at = USUAL_LEFT + ((value - usual.low) / span) * USUAL_WIDTH;
  return Math.min(DOT_MAX, Math.max(DOT_MIN, at));
}

export function usualStatus(value: number | null, usual: UsualRange | null): RangeStatus | null {
  return usual === null ? null : rangeStatus(value, { ...usual, mean: 0, count: 0 } satisfies Baseline);
}

export function partlyMeasuredPct(coverage: number | null): number | null {
  return coverage !== null && coverage < PARTLY_MEASURED_BELOW ? Math.round(coverage * 100) : null;
}
