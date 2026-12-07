import type { DayRecord } from '@openhoop/core';

import { daysBetween } from './cycle';
import { addDays, metricValue, shownLoad, visibleReadiness, type MetricKey } from './derived';
import { withSetAsideReason } from './explainMissing';
import type { TermId } from './terms';

export const HISTORY_VALUES = ['asleep', 'readiness', 'hrv', 'restingHr', 'respiratoryRate', 'spo2', 'skinTemp', 'load', 'steps'] as const satisfies readonly TermId[];
export type HistoryValue = (typeof HISTORY_VALUES)[number];

export const COMPLETE_FROM_PERCENT = 90;

export type Completeness = 'complete' | 'patchy' | 'missing';

export interface WeekCoverage {
  present: number;
  total: number;
}

export interface ValueCoverage {
  term: HistoryValue;
  days: number;
  total: number;
  completeness: Completeness;
  latestDay: string | null;
  reason: string | null;
  reasonDay: string | null;
  reasonDays: number;
  weeks: WeekCoverage[];
}

export type HistoryOverview = { kind: 'empty' } | { kind: 'history'; firstDay: string; lastDay: string; recordedDays: number; values: ValueCoverage[] };

interface Reading {
  value: number | null;
  reason: string | null;
}

type Read = (days: readonly DayRecord[], index: number, day: DayRecord) => Reading;

function derived(key: MetricKey, reason: (day: DayRecord) => string | null): Read {
  return (_days, _index, day) => ({ value: metricValue(day, key), reason: reason(day) });
}

const READ: Readonly<Record<HistoryValue, Read>> = {
  asleep: derived('asleepH', () => 'no-sleep'),
  readiness: derived('readiness', (day) => visibleReadiness(day).reason),
  hrv: derived('hrv', (day) => day.hrv.reason),
  restingHr: derived('restingHr', (day) => day.restingHr.reason),
  respiratoryRate: derived('respiratoryRate', (day) => day.respiratoryRate.reason),
  spo2: derived('spo2', (day) => day.spo2.reason),
  skinTemp: derived('skinTemp', (day) => day.skinTempC.reason),
  load: (days, index) => shownLoad(days, index),
  steps: derived('steps', () => 'no-data'),
};

const NO_RECORD: Reading = { value: null, reason: 'no-data' };

function completenessOf(present: number, total: number): Completeness {
  if (present === 0) return 'missing';
  return present * 100 >= total * COMPLETE_FROM_PERCENT ? 'complete' : 'patchy';
}

function coverageOf(days: readonly DayRecord[], calendar: readonly string[], indexOf: ReadonlyMap<string, number>, term: HistoryValue, today: string): ValueCoverage {
  const weeks: WeekCoverage[] = Array.from({ length: Math.ceil(calendar.length / 7) }, () => ({ present: 0, total: 0 }));
  const reasons = new Map<string, { count: number; lastDay: string }>();
  let latestDay: string | null = null;
  calendar.forEach((day, offset) => {
    const index = indexOf.get(day);
    const record = index === undefined ? undefined : days[index];
    const { value, reason: stored } = index === undefined || record === undefined ? NO_RECORD : READ[term](days, index, record);
    const reason = withSetAsideReason(term, stored, record);
    const present = value !== null && Number.isFinite(value);
    if (!present && day === today) return;
    const week = weeks[weeks.length - 1 - Math.floor((calendar.length - 1 - offset) / 7)];
    if (week === undefined) return;
    week.total += 1;
    if (present) {
      week.present += 1;
      latestDay = day;
    } else if (reason !== null) reasons.set(reason, { count: (reasons.get(reason)?.count ?? 0) + 1, lastDay: day });
  });
  const present = weeks.reduce((sum, week) => sum + week.present, 0);
  const total = weeks.reduce((sum, week) => sum + week.total, 0);
  const [top] = [...reasons].sort(([, a], [, b]) => b.count - a.count || b.lastDay.localeCompare(a.lastDay));
  return {
    term,
    days: present,
    total,
    completeness: completenessOf(present, total),
    latestDay,
    reason: top?.[0] ?? null,
    reasonDay: top?.[1].lastDay ?? null,
    reasonDays: top?.[1].count ?? 0,
    weeks,
  };
}

export function historyOverview(days: readonly DayRecord[], today: string): HistoryOverview {
  const first = days[0];
  const last = days[days.length - 1];
  if (first === undefined || last === undefined) return { kind: 'empty' };
  const calendar = Array.from({ length: daysBetween(first.day, last.day) + 1 }, (_, offset) => addDays(first.day, offset));
  const indexOf = new Map(days.map((day, index) => [day.day, index]));
  return {
    kind: 'history',
    firstDay: first.day,
    lastDay: last.day,
    recordedDays: days.length,
    values: HISTORY_VALUES.map((term) => coverageOf(days, calendar, indexOf, term, today)),
  };
}
