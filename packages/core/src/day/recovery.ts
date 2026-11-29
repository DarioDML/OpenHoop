import { ALGO, HRV_TREND_MIN_NIGHTS, hrvTrend, hrvTrendInputs, offNight } from '@openhoop/analytics';
import type { HrvTrendNight, OffNightHistory } from '@openhoop/analytics';
import type { DayRecord, HrvTrendRecord, OffNightRecord } from '../store/types';
import type { DayInputs } from './inputs';
import type { NightValues } from './night';

type RecoveryPart = Required<Pick<DayRecord, 'offNight' | 'hrvTrend'>>;

const NIGHTS_PER_RATE = 30;

function flaggedOf(day: DayRecord): boolean {
  return day.offNight?.flagged === true;
}

function offNightHistory(history: readonly DayRecord[]): OffNightHistory[] {
  return history.map((h) => ({
    restingHr: h.restingHr.value,
    respiratory: h.respiratoryRate.value,
    skinTempC: h.skinTempC.value,
    hrvMs: h.hrv.value,
    flagged: flaggedOf(h),
  }));
}

function offNightRecord(d: DayInputs, night: NightValues['part'], skin: Pick<DayRecord, 'skinTempC'>): OffNightRecord {
  const none = (reason: string): OffNightRecord => ({ algo: ALGO.offNight, reason, flagged: false, level: 'none', signals: [], checks: [] });
  if (d.measured === null) return none('no-sleep');
  const tonight = { restingHr: night.restingHr.value, respiratory: night.respiratoryRate.value, skinTempC: skin.skinTempC.value, hrvMs: night.hrv.value };
  const result = offNight(tonight, offNightHistory(d.history));
  if (!result.ok) return none(result.reason);
  const { flagged, level, signals, checks } = result.value;
  return { algo: result.algo, reason: null, flagged, level, signals: signals.map((s) => ({ ...s })), checks: checks.map((c) => ({ ...c })) };
}

function hrvTrendRecord(d: DayInputs, night: NightValues['part'], flaggedTonight: boolean): HrvTrendRecord {
  const nights: HrvTrendNight[] = [...d.history.map((h) => ({ hrvMs: h.hrv.value, flagged: flaggedOf(h) })), { hrvMs: night.hrv.value, flagged: flaggedTonight }];
  const { week, reference } = hrvTrendInputs(nights);
  const result = hrvTrend(nights);
  if (result.ok) return { algo: result.algo, reason: null, ...result.value, referenceNights: reference.length };
  const meanLn = week.length >= HRV_TREND_MIN_NIGHTS ? week.reduce((a, b) => a + b, 0) / week.length : null;
  return { algo: result.algo, reason: result.reason, meanLn, low: null, high: null, status: null, nights: week.length, referenceNights: reference.length };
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
