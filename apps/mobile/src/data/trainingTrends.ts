import {
  HRR_HARD_ZONE_S,
  LOAD_TREND_MIN_DOSES,
  LOAD_TREND_SEED_DAYS,
  loadFromSum,
  type HrrEvent,
  type LoadTrendState,
} from '@openhoop/analytics';
import type { ActivityRow, DayRecord } from '@openhoop/core';

import { dayEntries, dayOfActivity, toActivityType } from './activities';
export { countedWorkouts, isPossibleWorkout } from './countedWorkouts';
import type { ActivityType } from './activityDerived';
import { addDays } from './derived';

export const LOAD_TREND_CHART_DAYS = 91;
export const LOAD_TREND_CHART_MIN_DAYS = 7;
export const RECOVERY_CHART_MIN = 3;
export const RECOVERY_GROUP = 3;
export const RECOVERY_TREND_MIN = RECOVERY_GROUP * 2;
export const RECOVERY_SHOWN = 8;
export const RECOVERY_SAME_BPM = 8;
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
  trendDays: number;
  chart: LoadTrendPoint[] | null;
}

function dayNumber(day: string): number {
  return Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / DAY_MS;
}

function calendarDoses(days: readonly DayRecord[], index: number, running: boolean): (number | null)[] {
  const last = days[index];
  const first = days[0];
  if (last === undefined || first === undefined) return [];
  const byDay = new Map<number, number | null>();
  for (const d of days.slice(0, index + 1)) byDay.set(dayNumber(d.day), d.loadDose?.value ?? null);
  const out: (number | null)[] = [];
  for (let n = dayNumber(first.day); n <= dayNumber(last.day); n++) out.push(byDay.get(n) ?? null);
  return running ? out.slice(0, -1) : out;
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

export function loadTrendView(days: readonly DayRecord[], index: number, running = false): LoadTrendView {
  const record = days[index]?.loadTrend;
  if (record !== undefined && record.state !== null && record.fatigue !== null && record.fitness !== null) {
    return { state: record.state, fatigue: record.fatigue, fitness: record.fitness };
  }
  if (record === undefined) return { reason: 'no-data', daysNeeded: null };
  return { reason: record.reason ?? 'no-data', daysNeeded: daysUntilTrend(calendarDoses(days, index, running)) };
}

export function loadTrendCard(days: readonly DayRecord[], index: number, running = false): LoadTrendCard {
  const view = loadTrendView(days, index, running);
  const doses = calendarDoses(days, index, running);
  const recent = doses.slice(-LOAD_TREND_SEED_DAYS);
  const have = recent.filter((d) => d !== null).length;
  const day = days[index]?.day ?? null;
  const daysNeeded = 'daysNeeded' in view ? view.daysNeeded : null;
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
  const first = points.findIndex((p) => p.fatigue !== null);
  const shown = first < 0 ? [] : points.slice(first);
  const trendDays = shown.filter((p) => p.fatigue !== null).length;
  return {
    view,
    have,
    need: LOAD_TREND_SEED_DAYS,
    expectedDay: day === null || daysNeeded === null ? null : addDays(day, daysNeeded),
    trendDays,
    chart: 'state' in view && trendDays >= LOAD_TREND_CHART_MIN_DAYS ? shown : null,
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

function mean60(points: readonly RecoveryPoint[]): number {
  return points.reduce((sum, p) => sum + p.hrr60, 0) / points.length;
}

export function recoveryCard(days: readonly DayRecord[], index: number): RecoveryCard {
  const all = recoveryTrend(days.slice(0, index + 1));
  const points = all.slice(-RECOVERY_SHOWN);
  const latest = points[points.length - 1] ?? null;
  const count = points.length;
  const needed = Math.max(0, RECOVERY_TREND_MIN - all.length);
  const average60 = count === 0 ? null : mean60(points);
  if (latest === null) return { state: 'none', latest: null, points, count, needed, average60, from: null, to: null, direction: null };
  if (all.length < RECOVERY_TREND_MIN) return { state: 'first', latest, points, count, needed, average60, from: null, to: null, direction: null };
  const from = Math.round(mean60(points.slice(0, RECOVERY_GROUP)));
  const to = Math.round(mean60(points.slice(-RECOVERY_GROUP)));
  const change = to - from;
  const direction: RecoveryDirection = change >= RECOVERY_SAME_BPM ? 'quicker' : change <= -RECOVERY_SAME_BPM ? 'slower' : 'same';
  return { state: 'trend', latest, points, count, needed, average60, from, to, direction };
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


export function effortType(activities: readonly ActivityRow[], stopT: number, days: readonly DayRecord[] = []): ActivityType {
  const covers = (a: { start: number; end: number }): boolean => stopT >= a.start && stopT <= a.end + RECOVERY_STOP_AFTER_S;
  const match = activities.find((a) => a.deletedAt === null && covers(a));
  if (match !== undefined) return toActivityType(match.type);
  const around = new Set([dayOfActivity(days, stopT), dayOfActivity(days, stopT - RECOVERY_STOP_AFTER_S)]);
  for (const day of around) {
    if (day === null) continue;
    const type = dayEntries(days, day, activities).find((e) => e.kind === 'detected' && e.type !== null && covers(e))?.type ?? null;
    if (type !== null) return type;
  }
  return 'other';
}
