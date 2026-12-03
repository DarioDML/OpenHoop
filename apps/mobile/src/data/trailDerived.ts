import type { ExposureId, ExposureYears } from '@openhoop/analytics';

import { addDays } from './derived';
import { exposureWindow, isFullDay, latestEffectiveAge, type ExposureRequest } from './effectiveAgeDerived';

export const TRAIL_WEEKS = 12;
export const TRAIL_MIN_WEEKS = 6;
export const TRAIL_MIN_WORN_DAYS = 14;
export const TRAIL_STEADY_YEARS = 0.3;
export const TRAIL_PAUSED_WEEKS = 2;
export const TRAIL_MOVERS = 3;

const WEEK_DAYS = 7;

export interface TrailWeek {
  day: string;
  younger: number | null;
  exposures: ExposureYears[];
}

export interface TrailPoint {
  day: string;
  younger: number;
}

export interface TrailMover {
  id: ExposureId;
  from: number;
  to: number;
  change: number;
}

export type TrailDirection = 'younger' | 'steady' | 'older';

export type TrailView =
  | { state: 'no-age'; weeks: TrailWeek[] }
  | { state: 'building'; weeks: TrailWeek[]; counted: number; needed: number; from: string | null }
  | { state: 'paused'; weeks: TrailWeek[]; last: string }
  | { state: 'ready'; weeks: TrailWeek[]; direction: TrailDirection; moved: number; then: TrailPoint; now: TrailPoint; spanWeeks: number; movers: TrailMover[] };

// One point a week, counted back from today, so the newest point is the body age shown at the top of the screen.
function weekAt(request: ExposureRequest, weeksAgo: number): TrailWeek {
  const day = addDays(request.today, -weeksAgo * WEEK_DAYS);
  const days = weeksAgo === 0 ? request.days : request.days.filter((d) => d.day < day);
  const view = latestEffectiveAge({ ...request, days, today: day });
  const worn = exposureWindow(days, day).filter(isFullDay).length;
  const counted = view.result.ok && view.ageYears !== null && worn >= TRAIL_MIN_WORN_DAYS;
  return { day, younger: view.result.ok && counted ? -view.result.years : null, exposures: view.result.exposures };
}

export function trailChanges(then: TrailWeek, now: TrailWeek): TrailMover[] {
  const out: TrailMover[] = [];
  for (const to of now.exposures) {
    const from = then.exposures.find((e) => e.id === to.id);
    if (from !== undefined) out.push({ id: to.id, from: from.years, to: to.years, change: to.years - from.years });
  }
  return out.sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
}

function movers(then: TrailWeek, now: TrailWeek): TrailMover[] {
  return trailChanges(then, now).slice(0, TRAIL_MOVERS);
}

export function trailDirection(moved: number): TrailDirection {
  if (moved >= TRAIL_STEADY_YEARS) return 'younger';
  if (moved <= -TRAIL_STEADY_YEARS) return 'older';
  return 'steady';
}

// The direction is read from the change as it is shown, one decimal, so the number and the word never disagree.
export function trailMove(then: number, now: number): number {
  const change = now - then;
  const shown = Number(Math.abs(change).toFixed(1));
  return shown === 0 ? 0 : Math.sign(change) * shown;
}

export function bodyAgeTrail(request: ExposureRequest): TrailView {
  const weeks = Array.from({ length: TRAIL_WEEKS }, (_, i) => weekAt(request, TRAIL_WEEKS - 1 - i));
  if (latestEffectiveAge(request).ageYears === null) return { state: 'no-age', weeks };
  const counted = weeks.filter((w): w is TrailWeek & { younger: number } => w.younger !== null);
  const then = counted[0];
  const now = counted[counted.length - 1];
  if (then !== undefined && now !== undefined && !weeks.slice(-TRAIL_PAUSED_WEEKS).some((w) => w.younger !== null)) return { state: 'paused', weeks, last: now.day };
  if (then === undefined || now === undefined || counted.length < TRAIL_MIN_WEEKS) {
    const needed = TRAIL_MIN_WEEKS - counted.length;
    return { state: 'building', weeks, counted: counted.length, needed, from: counted.length === 0 ? null : addDays(request.today, needed * WEEK_DAYS) };
  }
  const moved = trailMove(then.younger, now.younger);
  const spanWeeks = Math.round((Date.parse(`${now.day}T00:00:00Z`) - Date.parse(`${then.day}T00:00:00Z`)) / 86_400_000 / WEEK_DAYS);
  return { state: 'ready', weeks, direction: trailDirection(moved), moved, then: { day: then.day, younger: then.younger }, now: { day: now.day, younger: now.younger }, spanWeeks, movers: movers(then, now) };
}
