import {
  HRR_HARD_ZONE_S,
  LOAD_TREND_MIN_DOSES,
  LOAD_TREND_SEED_DAYS,
  loadFromSum,
  loadTrendSeries,
  type HrrEvent,
  type LoadTrendState,
} from '@openhoop/analytics';
import type { ActivityRow, DayRecord, WorkoutRecord } from '@openhoop/core';

import { toActivityType } from './activities';
import type { ActivityType } from './activityDerived';
import { addDays } from './derived';

export const LOAD_TREND_CHART_DAYS = 91;
export const RECOVERY_TREND_MIN = 3;
export const RECOVERY_SHOWN = 8;
export const RECOVERY_SAME_BPM = 3;
export const RECOVERY_STOP_AFTER_S = 300;

const DAY_MS = 86_400_000;

export type LoadTrendView = { state: LoadTrendState; fatigue: number; fitness: number } | { reason: string; daysNeeded: number | null };

export interface LoadTrendPoint {
  day: string;
  fatigue: number | null;
  fitness: number | null;
}

export interface LoadTrendCard {
  view: LoadTrendView;
  have: number;
  need: number;
  expectedDay: string | null;
  soFar: number | null;
  soFarPoints: (number | null)[];
  points: LoadTrendPoint[];
}

function dayNumber(day: string): number {
  return Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / DAY_MS;
}

function calendarDoses(days: readonly DayRecord[], index: number): (number | null)[] {
  const last = days[index];
  const first = days[0];
  if (last === undefined || first === undefined) return [];
  const byDay = new Map<number, number | null>();
  for (const d of days.slice(0, index + 1)) byDay.set(dayNumber(d.day), d.loadDose?.value ?? null);
  const out: (number | null)[] = [];
  for (let n = dayNumber(first.day); n <= dayNumber(last.day); n++) out.push(byDay.get(n) ?? null);
  return out;
}

export function daysUntilTrend(doses: readonly (number | null)[]): number | null {
  for (let k = 0; k <= LOAD_TREND_SEED_DAYS * 2; k++) {
    if (doses.length + k < LOAD_TREND_SEED_DAYS) continue;
    const kept = doses.slice(Math.max(0, doses.length - Math.max(0, LOAD_TREND_SEED_DAYS - k)));
    const measured = (k >= LOAD_TREND_SEED_DAYS ? 0 : kept.filter((d) => d !== null).length) + Math.min(k, LOAD_TREND_SEED_DAYS);
    if (measured >= LOAD_TREND_MIN_DOSES) return k;
  }
  return null;
}

export function loadTrendView(days: readonly DayRecord[], index: number): LoadTrendView {
  const record = days[index]?.loadTrend;
  if (record !== undefined && record.state !== null && record.fatigue !== null && record.fitness !== null) {
    return { state: record.state, fatigue: record.fatigue, fitness: record.fitness };
  }
  if (record === undefined) return { reason: 'no-data', daysNeeded: null };
  return { reason: record.reason ?? 'no-data', daysNeeded: daysUntilTrend(calendarDoses(days, index)) };
}

export function loadTrendCard(days: readonly DayRecord[], index: number): LoadTrendCard {
  const view = loadTrendView(days, index);
  const doses = calendarDoses(days, index);
  const recent = doses.slice(-LOAD_TREND_SEED_DAYS);
  const have = recent.filter((d) => d !== null).length;
  const day = days[index]?.day ?? null;
  const daysNeeded = 'daysNeeded' in view ? view.daysNeeded : null;
  const series = loadTrendSeries(doses, false);
  const soFarPoints = series.slice(-LOAD_TREND_SEED_DAYS).map((p) => loadFromSum(p.fatigue));
  const lastSoFar = soFarPoints[soFarPoints.length - 1];
  const byDay = new Map(days.slice(0, index + 1).map((d) => [d.day, d] as const));
  const points: LoadTrendPoint[] =
    day === null
      ? []
      : Array.from({ length: LOAD_TREND_CHART_DAYS }, (_, i) => {
          const key = addDays(day, i - (LOAD_TREND_CHART_DAYS - 1));
          const trend = byDay.get(key)?.loadTrend;
          const ready = trend !== undefined && trend.state !== null;
          return {
            day: key,
            fatigue: ready && trend.fatigue !== null ? loadFromSum(trend.fatigue) : null,
            fitness: ready && trend.fitness !== null ? loadFromSum(trend.fitness) : null,
          };
        });
  return {
    view,
    have,
    need: LOAD_TREND_SEED_DAYS,
    expectedDay: day === null || daysNeeded === null ? null : addDays(day, daysNeeded),
    soFar: lastSoFar ?? null,
    soFarPoints,
    points,
  };
}

export interface RecoveryPoint {
  day: string;
  stopT: number;
  peakHr: number;
  hrr60: number;
  hrr120: number;
}

export function recoveryTrend(days: readonly DayRecord[]): RecoveryPoint[] {
  const out: RecoveryPoint[] = [];
  for (const d of days) {
    let best: HrrEvent | null = null;
    for (const e of d.hrRecovery?.events ?? []) if (best === null || e.peakHr > best.peakHr) best = e;
    if (best !== null) out.push({ day: d.day, stopT: best.stopT, peakHr: best.peakHr, hrr60: best.hrr60, hrr120: best.hrr120 });
  }
  return out;
}

export type RecoveryDirection = 'quicker' | 'slower' | 'same';

export interface RecoveryCard {
  state: 'trend' | 'first' | 'none';
  latest: RecoveryPoint | null;
  points: RecoveryPoint[];
  count: number;
  needed: number;
  average60: number | null;
  from: number | null;
  to: number | null;
  direction: RecoveryDirection | null;
}

export function recoveryCard(days: readonly DayRecord[], index: number): RecoveryCard {
  const all = recoveryTrend(days.slice(0, index + 1));
  const points = all.slice(-RECOVERY_SHOWN);
  const latest = points[points.length - 1] ?? null;
  const first = points[0] ?? null;
  const count = points.length;
  const needed = Math.max(0, RECOVERY_TREND_MIN - all.length);
  const average60 = count === 0 ? null : points.reduce((sum, p) => sum + p.hrr60, 0) / count;
  if (latest === null || first === null) return { state: 'none', latest: null, points, count, needed, average60, from: null, to: null, direction: null };
  if (all.length < RECOVERY_TREND_MIN) return { state: 'first', latest, points, count, needed, average60, from: null, to: null, direction: null };
  const change = latest.hrr60 - first.hrr60;
  const direction: RecoveryDirection = change >= RECOVERY_SAME_BPM ? 'quicker' : change <= -RECOVERY_SAME_BPM ? 'slower' : 'same';
  return { state: 'trend', latest, points, count, needed, average60, from: first.hrr60, to: latest.hrr60, direction };
}

export type ActivityRecovery = { kind: 'measured'; event: HrrEvent } | { kind: 'moving' };

export function activityRecovery(days: readonly DayRecord[], activity: { start: number; end: number; zoneSeconds: readonly number[] }): ActivityRecovery | null {
  let found: HrrEvent | null = null;
  for (const d of days) {
    for (const e of d.hrRecovery?.events ?? []) {
      if (e.stopT < activity.start || e.stopT > activity.end + RECOVERY_STOP_AFTER_S) continue;
      if (found === null || e.peakHr > found.peakHr) found = e;
    }
  }
  if (found !== null) return { kind: 'measured', event: found };
  const hard = (activity.zoneSeconds[4] ?? 0) + (activity.zoneSeconds[5] ?? 0);
  return hard >= HRR_HARD_ZONE_S ? { kind: 'moving' } : null;
}

export function isPossibleWorkout(workout: WorkoutRecord, activities: readonly ActivityRow[]): boolean {
  return workout.possible === true && !activities.some((a) => a.detectedStart === workout.start);
}

export function effortType(activities: readonly ActivityRow[], stopT: number): ActivityType {
  const match = activities.find((a) => a.deletedAt === null && stopT >= a.start && stopT <= a.end + RECOVERY_STOP_AFTER_S);
  return match === undefined ? 'other' : toActivityType(match.type);
}
