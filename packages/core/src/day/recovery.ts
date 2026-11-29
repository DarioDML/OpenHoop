import { ALGO, HRV_TREND_MIN_NIGHTS, hrvTrend, hrvTrendBand, hrvTrendInputs, offNight } from '@openhoop/analytics';
import type { HrvTrendNight, OffNightHistory } from '@openhoop/analytics';
import { dayNumber } from '../previewSummary';
import type { DayRecord, HrvTrendRecord, OffNightRecord } from '../store/types';
import type { DayInputs } from './inputs';
import type { NightValues } from './night';

type RecoveryPart = Required<Pick<DayRecord, 'offNight' | 'hrvTrend'>>;

const NIGHTS_PER_RATE = 30;

function flaggedOf(day: DayRecord): boolean {
  return day.offNight?.flagged === true;
}

function calendarNights<T>(history: readonly DayRecord[], key: string, of: (day: DayRecord) => T, empty: T): T[] {
  const out: T[] = [];
  let previous: number | null = null;
  for (const day of history) {
    const n = dayNumber(day.day);
    if (previous !== null) for (let k = previous + 1; k < n; k++) out.push(empty);
    out.push(of(day));
    previous = n;
  }
  if (previous !== null) for (let k = previous + 1; k < dayNumber(key); k++) out.push(empty);
  return out;
}

function offNightHistory(d: DayInputs): OffNightHistory[] {
  const empty: OffNightHistory = { restingHr: null, respiratory: null, skinTempC: null, hrvMs: null, flagged: false };
  return calendarNights(
    d.history,
    d.key,
    (h) => ({ restingHr: h.restingHr.value, respiratory: h.respiratoryRate.value, skinTempC: h.skinTempC.value, hrvMs: h.hrv.value, flagged: flaggedOf(h) }),
    empty,
  );
}

function offNightRecord(d: DayInputs, night: NightValues['part'], skin: Pick<DayRecord, 'skinTempC'>): OffNightRecord {
  const none = (reason: string): OffNightRecord => ({ algo: ALGO.offNight, reason, flagged: false, level: 'none', run: 0, signals: [], checks: [] });
  if (d.measured === null) return none('no-sleep');
  const tonight = { restingHr: night.restingHr.value, respiratory: night.respiratoryRate.value, skinTempC: skin.skinTempC.value, hrvMs: night.hrv.value };
  const result = offNight(tonight, offNightHistory(d));
  if (!result.ok) return none(result.reason);
  const { flagged, level, run, signals, checks } = result.value;
  return { algo: result.algo, reason: null, flagged, level, run, signals: signals.map((s) => ({ ...s })), checks: checks.map((c) => ({ ...c })) };
}

function hrvTrendRecord(d: DayInputs, night: NightValues['part'], flaggedTonight: boolean): HrvTrendRecord {
  const history = calendarNights<HrvTrendNight>(d.history, d.key, (h) => ({ hrvMs: h.hrv.value, flagged: flaggedOf(h) }), { hrvMs: null, flagged: false });
  const nights: HrvTrendNight[] = [...history, { hrvMs: night.hrv.value, flagged: flaggedTonight }];
  const { week, reference } = hrvTrendInputs(nights);
  const result = hrvTrend(nights);
  if (result.ok) return { algo: result.algo, reason: null, ...result.value, referenceNights: reference.length };
  const meanLn = week.length >= HRV_TREND_MIN_NIGHTS ? week.reduce((a, b) => a + b, 0) / week.length : null;
  const band = hrvTrendBand(reference);
  return { algo: result.algo, reason: result.reason, meanLn, low: band?.low ?? null, high: band?.high ?? null, status: null, nights: week.length, referenceNights: reference.length };
}

export function recoveryValues(d: DayInputs, night: NightValues['part'], skin: Pick<DayRecord, 'skinTempC' | 'skinTempDeviationC'>): RecoveryPart {
  const flag = offNightRecord(d, night, skin);
  return { offNight: flag, hrvTrend: hrvTrendRecord(d, night, flag.flagged) };
}

export function offNightRate(days: readonly DayRecord[]): { nights: number; perThirty: number } {
  let nights = 0;
  let first = 0;
  for (const day of days) {
    if (day.offNight === undefined || day.offNight.reason !== null) continue;
    nights++;
    if (day.offNight.level === 'first') first++;
  }
  return { nights, perThirty: nights === 0 ? 0 : (first / nights) * NIGHTS_PER_RATE };
}
