import {
  ALGO,
  HRV_TREND_LOOKBACK,
  HRV_TREND_MIN_NIGHTS,
  HRV_TREND_WINDOW,
  OFF_NIGHT_BASELINE_NIGHTS,
  hrvTrend,
  hrvTrendBand,
  hrvTrendInputs,
  offNight,
} from '@openhoop/analytics';
import type { HrvTrendNight, OffNightHistory } from '@openhoop/analytics';
import { itemAt } from '@openhoop/protocol/guards';
import { dayNumber } from '../previewSummary';
import type { DayRecord, HrvTrendRecord, OffNightRecord } from '../store/types';
import type { DayInputs } from './inputs';
import type { NightValues } from './night';

type RecoveryPart = Required<Pick<DayRecord, 'offNight' | 'hrvTrend'>>;

const NIGHTS_PER_RATE = 30;
const HRV_TREND_HISTORY_MAX = HRV_TREND_WINDOW + HRV_TREND_LOOKBACK - 1;

function flaggedOf(day: DayRecord): boolean {
  return day.offNight?.flagged === true;
}

function calendarNightsWindow<T>(
  history: readonly DayRecord[],
  todayNum: number,
  maxTailDays: number,
  of: (day: DayRecord) => T,
  empty: T,
): T[] {
  const len = history.length;
  if (len === 0) return [];
  const firstNum = dayNumber(itemAt(history, 0).day);
  const startNum = Math.max(firstNum, todayNum - maxTailDays);
  // Find first history index with dayNumber >= startNum by scanning backwards (history is sorted ascending).
  let startIdx = len;
  while (startIdx > 0 && dayNumber(itemAt(history, startIdx - 1).day) >= startNum) {
    startIdx--;
  }
  const out: T[] = [];
  let previous = startNum - 1;
  for (let i = startIdx; i < len; i++) {
    const day = itemAt(history, i);
    const n = dayNumber(day.day);
    for (let k = previous + 1; k < n; k++) out.push(empty);
    out.push(of(day));
    previous = n;
  }
  for (let k = previous + 1; k < todayNum; k++) out.push(empty);
  return out;
}

const EMPTY_OFF_NIGHT: OffNightHistory = { restingHr: null, respiratory: null, skinTempC: null, hrvMs: null, flagged: false };
const EMPTY_HRV_TREND: HrvTrendNight = { hrvMs: null, flagged: false };

function offNightTailDays(history: readonly DayRecord[], todayNum: number): number {
  let expected = todayNum - 1;
  let runDays = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    const day = itemAt(history, i);
    const n = dayNumber(day.day);
    if (n !== expected || !flaggedOf(day)) break;
    runDays++;
    expected--;
  }
  return Math.max(OFF_NIGHT_BASELINE_NIGHTS, runDays + 1);
}

function offNightRecord(d: DayInputs, todayNum: number, night: NightValues['part'], skin: Pick<DayRecord, 'skinTempC'>): OffNightRecord {
  const none = (reason: string): OffNightRecord => ({ algo: ALGO.offNight, reason, flagged: false, level: 'none', run: 0, signals: [], checks: [] });
  if (d.measured === null) return none('no-sleep');
  const first = d.history[0];
  if (first === undefined || todayNum - dayNumber(first.day) < OFF_NIGHT_BASELINE_NIGHTS) return none('needs-history');
  const tonight = { restingHr: night.restingHr.value, respiratory: night.respiratoryRate.value, skinTempC: skin.skinTempC.value, hrvMs: night.hrv.value };
  const tail = calendarNightsWindow(
    d.history,
    todayNum,
    offNightTailDays(d.history, todayNum),
    (h) => ({ restingHr: h.restingHr.value, respiratory: h.respiratoryRate.value, skinTempC: h.skinTempC.value, hrvMs: h.hrv.value, flagged: flaggedOf(h) }),
    EMPTY_OFF_NIGHT,
  );
  const result = offNight(tonight, tail);
  if (!result.ok) return none(result.reason);
  const { flagged, level, run, signals, checks } = result.value;
  return { algo: result.algo, reason: null, flagged, level, run, signals: signals.map((s) => ({ ...s })), checks: checks.map((c) => ({ ...c })) };
}

function hrvTrendRecord(d: DayInputs, todayNum: number, night: NightValues['part'], flaggedTonight: boolean): HrvTrendRecord {
  const nights = calendarNightsWindow<HrvTrendNight>(
    d.history,
    todayNum,
    HRV_TREND_HISTORY_MAX,
    (h) => ({ hrvMs: h.hrv.value, flagged: flaggedOf(h) }),
    EMPTY_HRV_TREND,
  );
  nights.push({ hrvMs: night.hrv.value, flagged: flaggedTonight });
  const { week, reference } = hrvTrendInputs(nights);
  const result = hrvTrend(nights);
  if (result.ok) return { algo: result.algo, reason: null, ...result.value, referenceNights: reference.length };
  const meanLn = week.length >= HRV_TREND_MIN_NIGHTS ? week.reduce((a, b) => a + b, 0) / week.length : null;
  const band = hrvTrendBand(reference);
  return { algo: result.algo, reason: result.reason, meanLn, low: band?.low ?? null, high: band?.high ?? null, status: null, nights: week.length, referenceNights: reference.length };
}

export function recoveryValues(d: DayInputs, night: NightValues['part'], skin: Pick<DayRecord, 'skinTempC' | 'skinTempDeviationC'>): RecoveryPart {
  const todayNum = dayNumber(d.key);
  const flag = offNightRecord(d, todayNum, night, skin);
  return { offNight: flag, hrvTrend: hrvTrendRecord(d, todayNum, night, flag.flagged) };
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
