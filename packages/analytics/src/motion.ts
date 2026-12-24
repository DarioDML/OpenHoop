import type { Interval } from './activity';
import type { Sample } from './types';

const MINUTE_S = 60;
const MINUTE_MIN_VALID_S = 30;

export const MOVING_MEAN_G = 0.3;
export const MOVING_STEPS_PER_MIN = 70;

export type MotionSample = Pick<Sample, 't'> & Partial<Pick<Sample, 'motionG'>>;

/** Mean wrist motion of each minute in g; null for a minute with under 30 measured seconds or with its middle in `asleep`. */
export function minuteMotion(samples: readonly MotionSample[], from: number, to: number, asleep: readonly Interval[] = []): (number | null)[] {
  const minutes = Math.max(0, Math.ceil((to - from) / MINUTE_S));
  const counts = new Int32Array(minutes);
  const sums = new Float64Array(minutes);
  for (const s of samples) {
    const g = s.motionG ?? null;
    if (g === null || !Number.isFinite(g) || g < 0 || s.t < from || s.t >= to) continue;
    const k = Math.floor((s.t - from) / MINUTE_S);
    counts[k] = (counts[k] ?? 0) + 1;
    sums[k] = (sums[k] ?? 0) + g;
  }
  return Array.from({ length: minutes }, (_, k) => {
    const count = counts[k] ?? 0;
    const middle = from + k * MINUTE_S + MINUTE_S / 2;
    if (count < MINUTE_MIN_VALID_S || asleep.some((s) => middle >= s.start && middle < s.end)) return null;
    return (sums[k] ?? 0) / count;
  });
}

/**
 * Minutes of clear movement among the minutes with motion: a mean of at least 0.30 g over the minute and its two neighbours, or
 * 70 steps in it. A neighbour without motion counts as the minute itself. Both limits were chosen on 75 people of Capture-24 and
 * tested on 76 others (docs/evidence.md); about half of these minutes are lighter than 3 MET.
 */
export function movingMinutes(motion: readonly (number | null)[], cadence: readonly (number | null)[]): { moving: number; measured: number } {
  let moving = 0;
  let measured = 0;
  motion.forEach((g, k) => {
    if (g === null) return;
    measured++;
    const around = ((motion[k - 1] ?? g) + g + (motion[k + 1] ?? g)) / 3;
    if (around >= MOVING_MEAN_G || (cadence[k] ?? 0) >= MOVING_STEPS_PER_MIN) moving++;
  });
  return { moving, measured };
}
