import { SET_ASIDE_HEART_RATE_REASON, SET_ASIDE_SLEEP_REASON, heartRateProblem, sleepProblem, spanProblem } from '@openhoop/analytics';
import type { HeartRateProblem, SetAsideValueReason, SpanProblem } from '@openhoop/analytics';
import type { ActivityRow } from './activities';
import type { DayRecord, Derived, SleepPeriodRecord } from './store/types';

export { SET_ASIDE_HEART_RATE_REASON, SET_ASIDE_SLEEP_REASON } from '@openhoop/analytics';

export const SET_ASIDE_HEART_RATE_FIELDS = ['min', 'avg', 'max', 'awakeAvg', 'resting'] as const;
export type SetAsideHeartRateField = (typeof SET_ASIDE_HEART_RATE_FIELDS)[number];

export interface SetAsideSpan {
  kind: 'workout' | 'sleep';
  day: string;
  start: number;
  end: number;
  reason: SpanProblem;
}

export interface SetAsideActivity {
  kind: 'activity';
  id: number;
  day: string | null;
  start: number;
  end: number;
  reason: SpanProblem;
}

export interface SetAsideHeartRate {
  kind: 'heart-rate';
  day: string;
  field: SetAsideHeartRateField;
  value: number;
  reason: HeartRateProblem;
}

export type SetAsideItem = SetAsideSpan | SetAsideActivity | SetAsideHeartRate;

type SummaryField = Exclude<SetAsideHeartRateField, 'resting'>;
const SUMMARY_FIELDS: readonly SummaryField[] = ['min', 'avg', 'max', 'awakeAvg'];

function heartRateValue(day: DayRecord, field: SetAsideHeartRateField): number | null {
  return field === 'resting' ? day.restingHr.value : (day.heartRate[field] ?? null);
}

function periodProblem(p: SleepPeriodRecord): SpanProblem | null {
  return sleepProblem(p.onset, p.offset);
}

export function daySetAside(day: DayRecord): SetAsideItem[] {
  const out: SetAsideItem[] = [];
  for (const w of day.workouts) {
    const reason = spanProblem(w.start, w.end);
    if (reason !== null) out.push({ kind: 'workout', day: day.day, start: w.start, end: w.end, reason });
  }
  for (const p of day.sleep.periods) {
    const reason = periodProblem(p);
    if (reason !== null) out.push({ kind: 'sleep', day: day.day, start: p.onset, end: p.offset, reason });
  }
  for (const field of SET_ASIDE_HEART_RATE_FIELDS) {
    const value = heartRateValue(day, field);
    const reason = heartRateProblem(value);
    if (value !== null && reason !== null) out.push({ kind: 'heart-rate', day: day.day, field, value, reason });
  }
  return out;
}

function aside(d: Derived, reason: SetAsideValueReason): Derived {
  return { ...d, value: null, reason, coverage: null };
}

function withoutNight(day: DayRecord): DayRecord {
  const reason = SET_ASIDE_SLEEP_REASON;
  const { offNight: _offNight, ...rest } = day;
  const { sleep } = day;
  return {
    ...rest,
    sleep: {
      ...sleep,
      asleepS: null,
      inBedS: null,
      debt: aside(sleep.debt, reason),
      consistency: aside(sleep.consistency, reason),
      score: aside(sleep.score, reason),
      ...(sleep.bank === undefined ? {} : { bank: aside(sleep.bank, reason) }),
      ...(sleep.hrDip === undefined ? {} : { hrDip: aside(sleep.hrDip, reason) }),
      ...(sleep.stages === undefined ? {} : { stages: { ...sleep.stages, reason, coverage: null, totals: null } }),
      ...(sleep.stateRuns === undefined ? {} : { stateRuns: [] }),
      ...(sleep.regularity === undefined ? {} : { regularity: aside(sleep.regularity, reason) }),
    },
    hrv: aside(day.hrv, reason),
    ...(day.hrvBeatsRejected === undefined ? {} : { hrvBeatsRejected: aside(day.hrvBeatsRejected, reason) }),
    restingHr: aside(day.restingHr, reason),
    respiratoryRate: aside(day.respiratoryRate, reason),
    ...(day.respiratoryClearShare === undefined ? {} : { respiratoryClearShare: aside(day.respiratoryClearShare, reason) }),
    spo2: aside(day.spo2, reason),
    skinTempC: aside(day.skinTempC, reason),
    skinTempDeviationC: aside(day.skinTempDeviationC, reason),
    ...(day.skinTempAuxC === undefined ? {} : { skinTempAuxC: null }),
    readiness: aside(day.readiness, reason),
    readinessContributions: null,
    ...(day.hrvTrend === undefined ? {} : { hrvTrend: { ...day.hrvTrend, reason, meanLn: null, low: null, high: null, status: null } }),
  };
}

function withoutRestingHr(day: DayRecord): DayRecord {
  const reason = SET_ASIDE_HEART_RATE_REASON;
  return { ...day, restingHr: aside(day.restingHr, reason), readiness: aside(day.readiness, reason), readinessContributions: null };
}

function cleanHeartRate(heartRate: DayRecord['heartRate']): DayRecord['heartRate'] {
  const out = { ...heartRate };
  for (const field of SUMMARY_FIELDS) {
    if (heartRateProblem(out[field] ?? null) !== null) out[field] = null;
  }
  return out;
}

export function plausibleDay(day: DayRecord): DayRecord {
  const workouts = day.workouts.filter((w) => spanProblem(w.start, w.end) === null);
  const periods = day.sleep.periods.filter((p) => periodProblem(p) === null);
  const nightAside = day.sleep.periods.some((p) => !p.nap && periodProblem(p) !== null);
  const summaryAside = SUMMARY_FIELDS.some((field) => heartRateProblem(day.heartRate[field] ?? null) !== null);
  const restingAside = heartRateProblem(day.restingHr.value) !== null;
  if (workouts.length === day.workouts.length && periods.length === day.sleep.periods.length && !summaryAside && !restingAside) return day;
  const kept: DayRecord = {
    ...day,
    workouts,
    ...(workouts.length === day.workouts.length ? {} : { asideWorkouts: day.workouts.filter((w) => spanProblem(w.start, w.end) !== null) }),
    sleep: periods.length === day.sleep.periods.length ? day.sleep : { ...day.sleep, periods, asidePeriods: day.sleep.periods.filter((p) => periodProblem(p) !== null) },
    heartRate: summaryAside ? cleanHeartRate(day.heartRate) : day.heartRate,
  };
  if (nightAside) return withoutNight(kept);
  return restingAside ? withoutRestingHr(kept) : kept;
}

function liveActivity(row: Pick<ActivityRow, 'deletedAt'>): boolean {
  return row.deletedAt === null;
}

export function plausibleActivities<R extends Pick<ActivityRow, 'start' | 'end' | 'deletedAt'>>(rows: readonly R[]): R[] {
  return rows.filter((row) => !liveActivity(row) || spanProblem(row.start, row.end) === null);
}

function dayOf(days: readonly DayRecord[], t: number): string | null {
  return days.find((d) => t >= d.start && t < d.end)?.day ?? null;
}

export function activitySetAside(rows: readonly ActivityRow[], days: readonly DayRecord[]): SetAsideActivity[] {
  const out: SetAsideActivity[] = [];
  for (const row of rows) {
    if (!liveActivity(row)) continue;
    const reason = spanProblem(row.start, row.end);
    if (reason !== null) out.push({ kind: 'activity', id: row.id, day: dayOf(days, row.start), start: row.start, end: row.end, reason });
  }
  return out;
}

export function unhandledSetAside(items: readonly SetAsideItem[], activities: readonly ActivityRow[]): SetAsideItem[] {
  const handled = new Set(activities.filter((row) => row.source === 'auto').map((row) => row.detectedStart));
  return items.filter((item) => item.kind !== 'workout' || !handled.has(item.start));
}

export function setAsideItems(days: readonly DayRecord[], activities: readonly ActivityRow[] = []): SetAsideItem[] {
  return [...unhandledSetAside(days.flatMap(daySetAside), activities), ...activitySetAside(activities, days)];
}

export function asideActivities<R extends Pick<ActivityRow, 'start' | 'end' | 'deletedAt'>>(rows: readonly R[]): R[] {
  return rows.filter((row) => liveActivity(row) && spanProblem(row.start, row.end) !== null);
}
