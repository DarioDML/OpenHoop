import { HRV_TREND_MIN_NIGHTS, HRV_TREND_REFERENCE, HRV_TREND_WINDOW, OFF_NIGHT_Z } from '@openhoop/analytics';
import type { HrvTrendStatus, OffNightCheck, OffNightSignal } from '@openhoop/analytics';
import type { DayRecord, Derived, HrvTrendRecord } from '@openhoop/core';

import type { TranslationKey } from '@/i18n';

import { addDays } from './derived';
import { TERMS } from './terms';

export const OFF_NIGHT_TRACK_SPREADS = 6;
export const OFF_NIGHT_USUAL_SPREADS = OFF_NIGHT_Z;
export const HRV_TREND_CHART_DAYS = 42;

const DOT_MIN = 0.03;
const DOT_MAX = 0.97;
const OFF_WRIST_REASONS: readonly string[] = ['no-data', 'no-sleep'];

export type OffNightRowStatus = 'outside' | 'within' | 'missing' | 'unrated';

export interface OffNightRow {
  signal: OffNightSignal;
  label: TranslationKey;
  status: OffNightRowStatus;
  value: number | null;
  delta: number | null;
  usualLow: number | null;
  usualHigh: number | null;
  dot: number | null;
  reason: string | null;
}

export interface OffNightView {
  level: 'first' | 'repeat';
  run: number;
  signals: readonly { signal: OffNightSignal; label: TranslationKey; z: number }[];
  rows: readonly OffNightRow[];
  compared: number;
  outside: number;
  allRose: boolean;
}

export const OFF_NIGHT_LABELS: Readonly<Record<OffNightSignal, TranslationKey>> = {
  restingHr: TERMS.restingHr.name,
  respiratory: TERMS.respiratoryRate.name,
  skinTemp: TERMS.skinTemp.name,
  lnRmssd: 'offNight.signal.lnRmssd',
};

function sourceOf(day: DayRecord, signal: OffNightSignal): Derived {
  switch (signal) {
    case 'restingHr':
      return day.restingHr;
    case 'respiratory':
      return day.respiratoryRate;
    case 'skinTemp':
      return day.skinTempC;
    case 'lnRmssd':
      return day.hrv;
  }
}

function inShownUnits(signal: OffNightSignal, value: number, centre: number): number {
  if (signal === 'lnRmssd') return Math.exp(value);
  if (signal === 'skinTemp') return value - centre;
  return value;
}

function statusOf(check: OffNightCheck): OffNightRowStatus {
  if (check.value === null) return 'missing';
  if (check.z === null) return 'unrated';
  return Math.abs(check.z) > OFF_NIGHT_Z ? 'outside' : 'within';
}

function rowOf(day: DayRecord, check: OffNightCheck): OffNightRow {
  const { signal, value, centre, spread, z } = check;
  const status = statusOf(check);
  const reason = value === null ? (sourceOf(day, signal).reason ?? 'missing-signal') : null;
  if (centre === null || spread === null) {
    return { signal, label: OFF_NIGHT_LABELS[signal], status, value: null, delta: null, usualLow: null, usualHigh: null, dot: null, reason };
  }
  const usual = inShownUnits(signal, centre, centre);
  const shown = value === null ? null : inShownUnits(signal, value, centre);
  return {
    signal,
    label: OFF_NIGHT_LABELS[signal],
    status,
    value: shown,
    delta: shown === null ? null : shown - usual,
    usualLow: inShownUnits(signal, centre - OFF_NIGHT_USUAL_SPREADS * spread, centre),
    usualHigh: inShownUnits(signal, centre + OFF_NIGHT_USUAL_SPREADS * spread, centre),
    dot: z === null ? null : Math.min(DOT_MAX, Math.max(DOT_MIN, 0.5 + z / (2 * OFF_NIGHT_TRACK_SPREADS))),
    reason,
  };
}

export function offNightView(days: readonly DayRecord[], index: number): OffNightView | null {
  const day = days[index];
  const flag = day?.offNight;
  if (day === undefined || flag === undefined || flag.reason !== null || !flag.flagged) return null;
  if (flag.level !== 'first' && flag.level !== 'repeat') return null;
  const rows = flag.checks.map((check) => rowOf(day, check));
  return {
    level: flag.level,
    run: flag.run,
    signals: flag.signals.map((s) => ({ signal: s.signal, label: OFF_NIGHT_LABELS[s.signal], z: s.z })),
    rows,
    compared: rows.filter((r) => r.status === 'outside' || r.status === 'within').length,
    outside: rows.filter((r) => r.status === 'outside').length,
    allRose: flag.signals.every((s) => s.z > 0),
  };
}

export interface HrvTrendPoint {
  day: string;
  meanMs: number | null;
  lowMs: number | null;
  highMs: number | null;
}

export interface HrvWeekNight {
  day: string;
  recorded: boolean;
}

export type HrvTrendView =
  | { kind: 'status'; status: HrvTrendStatus; meanMs: number; lowMs: number; highMs: number; streakDays: number; chart: readonly HrvTrendPoint[] }
  | { kind: 'building'; meanMs: number | null; nights: number; have: number; need: number; more: number; chart: readonly HrvTrendPoint[] }
  | { kind: 'needs'; week: readonly HrvWeekNight[]; recorded: number; more: number; offWrist: boolean; lowMs: number | null; highMs: number | null }
  | { kind: 'none'; reason: string };

const msOf = (ln: number | null): number | null => (ln === null ? null : Math.exp(ln));

function byDay(days: readonly DayRecord[]): Map<string, DayRecord> {
  return new Map(days.map((d) => [d.day, d]));
}

function chartOf(days: readonly DayRecord[], endDay: string): HrvTrendPoint[] {
  const lookup = byDay(days);
  return Array.from({ length: HRV_TREND_CHART_DAYS }, (_, k) => {
    const key = addDays(endDay, k - (HRV_TREND_CHART_DAYS - 1));
    const record = lookup.get(key)?.hrvTrend;
    return { day: key, meanMs: msOf(record?.meanLn ?? null), lowMs: msOf(record?.low ?? null), highMs: msOf(record?.high ?? null) };
  });
}

function streakOf(days: readonly DayRecord[], endDay: string, status: HrvTrendStatus): number {
  const lookup = byDay(days);
  let streak = 0;
  for (let key = endDay; lookup.get(key)?.hrvTrend?.status === status; key = addDays(key, -1)) streak++;
  return streak;
}

function nightsUntilEnough(recorded: readonly boolean[]): number {
  for (let more = 1; more < HRV_TREND_WINDOW; more++) {
    const kept = recorded.slice(more).filter(Boolean).length;
    if (kept + more >= HRV_TREND_MIN_NIGHTS) return more;
  }
  return HRV_TREND_MIN_NIGHTS;
}

function needsView(days: readonly DayRecord[], endDay: string, record: HrvTrendRecord): HrvTrendView {
  const lookup = byDay(days);
  const week = Array.from({ length: HRV_TREND_WINDOW }, (_, k) => {
    const key = addDays(endDay, k - (HRV_TREND_WINDOW - 1));
    const record = lookup.get(key);
    return { day: key, recorded: record !== undefined && record.hrv.value !== null, reason: record === undefined ? 'no-data' : record.hrv.reason };
  });
  const recorded = week.map((w) => w.recorded);
  return {
    kind: 'needs',
    week: week.map(({ day, recorded: r }) => ({ day, recorded: r })),
    recorded: recorded.filter(Boolean).length,
    more: nightsUntilEnough(recorded),
    offWrist: week.every((w) => w.recorded || (w.reason !== null && OFF_WRIST_REASONS.includes(w.reason))),
    lowMs: msOf(record.low),
    highMs: msOf(record.high),
  };
}

export function hrvTrendView(days: readonly DayRecord[], index: number): HrvTrendView {
  const day = days[index];
  const record = day?.hrvTrend;
  if (day === undefined || record === undefined) return { kind: 'none', reason: 'no-data' };
  if (record.reason === null && record.status !== null && record.meanLn !== null && record.low !== null && record.high !== null) {
    return {
      kind: 'status',
      status: record.status,
      meanMs: Math.exp(record.meanLn),
      lowMs: Math.exp(record.low),
      highMs: Math.exp(record.high),
      streakDays: streakOf(days, day.day, record.status),
      chart: chartOf(days, day.day),
    };
  }
  if (record.reason === 'needs-history') {
    const have = Math.min(HRV_TREND_REFERENCE, record.referenceNights);
    return { kind: 'building', meanMs: msOf(record.meanLn), nights: record.nights, have, need: HRV_TREND_REFERENCE, more: HRV_TREND_REFERENCE - have, chart: chartOf(days, day.day) };
  }
  if (record.reason === 'low-coverage') return needsView(days, day.day, record);
  return { kind: 'none', reason: record.reason ?? 'no-data' };
}
