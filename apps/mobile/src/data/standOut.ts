import { HRV_V2_MIN_BEAT_FRACTION, OFF_NIGHT_MIN_SD, standOuts } from '@openhoop/analytics';
import type { StandOutReading } from '@openhoop/analytics';
import { ONGOING_GAP_S } from '@openhoop/core/thresholds';
import type { DayRecord } from '@openhoop/core';

import { mainNightSpan } from './dailyDerived';
import { BASELINE_DAYS, MIN_BASELINE_NIGHTS, addDays, baselineAt, baselineValues, metricValue, type Baseline } from './derived';

export const STAND_OUT_KEYS = ['restingHr', 'hrv', 'respiratoryRate', 'skinTemp', 'spo2', 'asleepH', 'steps', 'load'] as const;
export type StandOutKey = (typeof STAND_OUT_KEYS)[number];

export type StandOutSpan = 'night' | 'day';

export const STAND_OUT_SPAN: Readonly<Record<StandOutKey, StandOutSpan>> = {
  restingHr: 'night',
  hrv: 'night',
  respiratoryRate: 'night',
  skinTemp: 'night',
  spo2: 'night',
  asleepH: 'night',
  steps: 'day',
  load: 'day',
};

/** Own days further back than this are not compared, so a long stretch without the band starts a new history. */
export const STAND_OUT_LOOKBACK_DAYS = 2 * BASELINE_DAYS;
export const STAND_OUT_MAX_BEATS_REJECTED = 1 - HRV_V2_MIN_BEAT_FRACTION;

const ASLEEP_MIN_SPREAD_H = 0.25;
const STEPS_MIN_SPREAD = 500;
const LOAD_MIN_SPREAD = 1;
const SPO2_MIN_SPREAD = 1;
const PARTIAL_DAY = 'partial-day';
const CLOCK_OFFSET = 'clock-offset';

function minSpread(key: StandOutKey, usual: number): number {
  switch (key) {
    case 'restingHr':
      return OFF_NIGHT_MIN_SD.restingHr;
    case 'hrv':
      return usual * OFF_NIGHT_MIN_SD.lnRmssd;
    case 'respiratoryRate':
      return OFF_NIGHT_MIN_SD.respiratory;
    case 'skinTemp':
      return OFF_NIGHT_MIN_SD.skinTemp;
    case 'spo2':
      return SPO2_MIN_SPREAD;
    case 'asleepH':
      return ASLEEP_MIN_SPREAD_H;
    case 'steps':
      return STEPS_MIN_SPREAD;
    case 'load':
      return LOAD_MIN_SPREAD;
  }
}

/** The calculations behind a value; two days with a different one are never compared. */
function calculationOf(day: DayRecord, key: StandOutKey): string {
  switch (key) {
    case 'restingHr':
      return day.restingHr.algo;
    case 'hrv':
      return day.hrv.algo;
    case 'respiratoryRate':
      return day.respiratoryRate.algo;
    case 'skinTemp':
      return day.skinTempC.algo;
    case 'spo2':
      return day.spo2.algo;
    case 'load':
      return `${day.load.algo}|${day.loadMaxHr?.algo ?? ''}`;
    case 'asleepH':
    case 'steps':
      return '';
  }
}

function measured(day: DayRecord, key: StandOutKey): boolean {
  if (day.flags.includes(CLOCK_OFFSET) || metricValue(day, key) === null) return false;
  if (STAND_OUT_SPAN[key] === 'day') return !day.flags.includes(PARTIAL_DAY);
  if (key === 'hrv') return (day.hrvBeatsRejected?.value ?? 0) <= STAND_OUT_MAX_BEATS_REJECTED;
  if (key === 'asleepH') return (day.sleep.stages?.reason ?? null) === null && day.sleep.periods.every((p) => p.nap || p.source !== 'manual');
  return true;
}

/** Earlier days a value may be compared with. Days without the value stay in, so the window is the one of the normal ranges. */
function comparableDays(days: readonly DayRecord[], index: number, key: StandOutKey): DayRecord[] {
  const day = days[index];
  if (day === undefined) return [];
  const oldest = addDays(day.day, -STAND_OUT_LOOKBACK_DAYS);
  const calculation = calculationOf(day, key);
  const out: DayRecord[] = [];
  for (let i = index - 1; i >= 0 && out.length < BASELINE_DAYS; i--) {
    const earlier = days[i];
    if (earlier === undefined || earlier.day < oldest) break;
    if (metricValue(earlier, key) !== null && (!measured(earlier, key) || earlier.deviceId !== day.deviceId || calculationOf(earlier, key) !== calculation)) continue;
    out.push(earlier);
  }
  return out.reverse();
}

function nightRunning(day: DayRecord): boolean {
  const night = mainNightSpan(day);
  return night !== null && night.offset >= day.end - ONGOING_GAP_S;
}

function judgeable(days: readonly DayRecord[], index: number, key: StandOutKey): boolean {
  const day = days[index];
  if (day === undefined || !measured(day, key)) return false;
  if (index < days.length - 1) return true;
  return STAND_OUT_SPAN[key] === 'night' && !nightRunning(day);
}

export interface StandOutItem {
  key: StandOutKey;
  span: StandOutSpan;
  direction: 'above' | 'below';
  value: number;
  usual: Baseline;
  /** Earlier values on the near side of this one, out of `of`. */
  beyond: number;
  of: number;
  distance: number;
}

export type StandOutState =
  | { kind: 'no-values'; reason: 'none' | 'clock' | 'running' }
  | { kind: 'needs-history'; missing: number }
  | { kind: 'compared'; items: readonly StandOutItem[]; compared: readonly StandOutKey[] };

interface Candidate {
  key: StandOutKey;
  value: number;
  usual: Baseline;
  earlier: readonly number[];
}

function candidateFor(days: readonly DayRecord[], index: number, key: StandOutKey): Candidate | { key: StandOutKey; have: number } | null {
  const day = days[index];
  if (day === undefined || !judgeable(days, index, key)) return null;
  const value = metricValue(day, key);
  if (value === null) return null;
  const window = [...comparableDays(days, index, key), day];
  const earlier = baselineValues(window, window.length - 1, key);
  const usual = baselineAt(window, window.length - 1, key);
  return usual === null ? { key, have: earlier.length } : { key, value, usual, earlier };
}

function noValuesReason(days: readonly DayRecord[], index: number): 'none' | 'clock' | 'running' {
  const day = days[index];
  if (day === undefined) return 'none';
  if (day.flags.includes(CLOCK_OFFSET)) return 'clock';
  return index === days.length - 1 && nightRunning(day) ? 'running' : 'none';
}

export function standOutAt(days: readonly DayRecord[], index: number): StandOutState {
  const candidates: Candidate[] = [];
  let most: number | null = null;
  for (const key of STAND_OUT_KEYS) {
    const found = candidateFor(days, index, key);
    if (found === null) continue;
    if ('have' in found) most = Math.max(most ?? 0, found.have);
    else candidates.push(found);
  }
  if (candidates.length === 0) {
    return most === null ? { kind: 'no-values', reason: noValuesReason(days, index) } : { kind: 'needs-history', missing: Math.max(1, MIN_BASELINE_NIGHTS - most) };
  }
  const readings = candidates.map(
    ({ key, value, usual }): StandOutReading<StandOutKey> => ({ key, value, mean: usual.mean, sd: (usual.high - usual.low) / 2, count: usual.count, minSpread: minSpread(key, usual.mean) }),
  );
  const items = standOuts(readings).flatMap(({ key, direction, distance }): StandOutItem[] => {
    const candidate = candidates.find((c) => c.key === key);
    if (candidate === undefined) return [];
    const { value, usual, earlier } = candidate;
    const beyond = earlier.filter((v) => (direction === 'above' ? v < value : v > value)).length;
    return [{ key, span: STAND_OUT_SPAN[key], direction, value, usual, beyond, of: earlier.length, distance }];
  });
  return { kind: 'compared', items, compared: candidates.map((c) => c.key) };
}

export interface StandOutDay {
  day: string;
  keys: readonly StandOutKey[];
}

/** Earlier days with something that stood out, newest first. */
export function standOutHistory(days: readonly DayRecord[], before: string): StandOutDay[] {
  const out: StandOutDay[] = [];
  for (let i = days.length - 1; i >= 0; i--) {
    const day = days[i];
    if (day === undefined || day.day >= before) continue;
    const state = standOutAt(days, i);
    if (state.kind === 'compared' && state.items.length > 0) out.push({ day: day.day, keys: state.items.map((item) => item.key) });
  }
  return out;
}
