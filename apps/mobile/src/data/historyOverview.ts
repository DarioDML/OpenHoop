import type { DayRecord } from '@openhoop/core';

import { metricValue, shownLoad, visibleReadiness, type MetricKey } from './derived';
import type { TermId } from './terms';

export const HISTORY_VALUES = ['readiness', 'asleep', 'hrv', 'restingHr', 'respiratoryRate', 'spo2', 'skinTemp', 'load', 'steps'] as const satisfies readonly TermId[];
export type HistoryValue = (typeof HISTORY_VALUES)[number];

export const COMPLETE_FROM_PERCENT = 90;

export type Completeness = 'complete' | 'patchy' | 'missing';

export interface ValueCoverage {
  term: HistoryValue;
  days: number;
  completeness: Completeness;
  reason: string | null;
  reasonDay: string | null;
}

export type HistoryOverview = { kind: 'empty' } | { kind: 'history'; firstDay: string; lastDay: string; dayCount: number; values: ValueCoverage[] };

interface Reading {
  value: number | null;
  reason: string | null;
}

type Read = (days: readonly DayRecord[], index: number, day: DayRecord) => Reading;

function derived(key: MetricKey, reason: (day: DayRecord) => string | null): Read {
  return (_days, _index, day) => ({ value: metricValue(day, key), reason: reason(day) });
}

const READ: Readonly<Record<HistoryValue, Read>> = {
  readiness: derived('readiness', (day) => visibleReadiness(day).reason),
  asleep: derived('asleepH', () => 'no-sleep'),
  hrv: derived('hrv', (day) => day.hrv.reason),
  restingHr: derived('restingHr', (day) => day.restingHr.reason),
  respiratoryRate: derived('respiratoryRate', (day) => day.respiratoryRate.reason),
  spo2: derived('spo2', (day) => day.spo2.reason),
  skinTemp: derived('skinTemp', (day) => day.skinTempC.reason),
  load: (days, index) => shownLoad(days, index),
  steps: derived('steps', () => 'no-data'),
};

function completenessOf(present: number, total: number): Completeness {
  if (present === 0) return 'missing';
  return present * 100 >= total * COMPLETE_FROM_PERCENT ? 'complete' : 'patchy';
}

function coverageOf(days: readonly DayRecord[], term: HistoryValue): ValueCoverage {
  let present = 0;
  const reasons = new Map<string, { count: number; lastDay: string }>();
  days.forEach((day, index) => {
    const { value, reason } = READ[term](days, index, day);
    if (value !== null && Number.isFinite(value)) present += 1;
    else if (reason !== null) reasons.set(reason, { count: (reasons.get(reason)?.count ?? 0) + 1, lastDay: day.day });
  });
  const completeness = completenessOf(present, days.length);
  const [top] = [...reasons].sort(([, a], [, b]) => b.count - a.count || b.lastDay.localeCompare(a.lastDay));
  const why = completeness === 'complete' ? undefined : top;
  return { term, days: present, completeness, reason: why?.[0] ?? null, reasonDay: why?.[1].lastDay ?? null };
}

export function historyOverview(days: readonly DayRecord[]): HistoryOverview {
  const first = days[0];
  const last = days[days.length - 1];
  if (first === undefined || last === undefined) return { kind: 'empty' };
  return { kind: 'history', firstDay: first.day, lastDay: last.day, dayCount: days.length, values: HISTORY_VALUES.map((term) => coverageOf(days, term)) };
}
