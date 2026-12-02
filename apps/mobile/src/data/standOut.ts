import { OFF_NIGHT_MIN_SD, standOuts } from '@openhoop/analytics';
import type { SleepStateRun, StandOutReading } from '@openhoop/analytics';
import { ONGOING_GAP_S } from '@openhoop/core/thresholds';
import type { DayRecord } from '@openhoop/core';

import { mainNightSpan } from './dailyDerived';
import { BASELINE_DAYS, MIN_BASELINE_NIGHTS, addDays, baselineAt, baselineValues, mean, metricValue, type Baseline } from './derived';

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

const SKEWED: ReadonlySet<StandOutKey> = new Set<StandOutKey>(['hrv', 'steps', 'load']);

/** Own days further back than this are not compared, so a long stretch without the band starts a new history. */
export const STAND_OUT_LOOKBACK_DAYS = 2 * BASELINE_DAYS;
/** The band has to record this long within 20 minutes before a night and, awake, after it; otherwise the night may be cut off. */
export const STAND_OUT_NIGHT_EDGE_S = 300;
/** The calculation itself is content with a quarter of an hour; a night that rests on less than half is not compared. */
export const STAND_OUT_MIN_HRV_COVERAGE = 0.5;

const ASLEEP_MIN_SPREAD_H = 0.25;
const STEPS_MIN_SPREAD = 500;
const LOAD_MIN_SPREAD = 1;
const SPO2_MIN_SPREAD = 1;
const PARTIAL_DAY = 'partial-day';
const CLOCK_OFFSET = 'clock-offset';

function minSpread(key: StandOutKey, earlier: readonly number[]): number {
  switch (key) {
    case 'restingHr':
      return OFF_NIGHT_MIN_SD.restingHr;
    case 'hrv':
      return (mean(earlier) ?? 0) * OFF_NIGHT_MIN_SD.lnRmssd;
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

function overlapS(runs: readonly SleepStateRun[], from: number, to: number, awakeOnly: boolean): number {
  return runs.reduce((sum, [start, end, asleep]) => (awakeOnly && asleep === 1 ? sum : sum + Math.max(0, Math.min(end, to) - Math.max(start, from))), 0);
}

function longestSilenceS(runs: readonly SleepStateRun[], from: number, to: number): number {
  let reached = from;
  let longest = 0;
  for (const [start, end] of runs) {
    if (end <= from || start >= to) continue;
    longest = Math.max(longest, start - reached);
    reached = Math.max(reached, end);
  }
  return Math.max(longest, to - reached);
}

/** `cut`: the band did not record the whole night. `open`: nothing shows yet that the night is over. `fresh`: over, but only just. */
export type NightState = 'none' | 'whole' | 'fresh' | 'open' | 'cut';

export function nightStateAt(days: readonly DayRecord[], index: number): NightState {
  const day = days[index];
  const night = day === undefined ? null : mainNightSpan(day);
  if (day === undefined || night === null) return 'none';
  const runs = day.sleep.stateRuns ?? [];
  const before = days[index - 1]?.sleep.stateRuns ?? [];
  const over = night.offset + 1;
  if (overlapS([...before, ...runs], night.onset - ONGOING_GAP_S, night.onset, false) < STAND_OUT_NIGHT_EDGE_S) return 'cut';
  if (longestSilenceS(runs, night.onset, over) > ONGOING_GAP_S) return 'cut';
  const newest = index === days.length - 1;
  if (overlapS(runs, over, over + ONGOING_GAP_S, true) < STAND_OUT_NIGHT_EDGE_S) return newest ? 'open' : 'cut';
  return newest && day.end - over < ONGOING_GAP_S ? 'fresh' : 'whole';
}

/** Why a value is not compared: none measured, too little signal, a gap, not over yet, typed in, a wrong clock, or too few own days. */
export type NotComparedReason = 'none' | 'signal' | 'gap' | 'notOver' | 'typed' | 'clock' | 'history';

export interface NotCompared {
  key: StandOutKey;
  reason: NotComparedReason;
  /** Own nights or days still missing, for `history`. */
  missing: number;
}

export interface StandOutItem {
  key: StandOutKey;
  span: StandOutSpan;
  direction: 'above' | 'below';
  value: number;
  /** The normal range the rest of the app shows for this day; it also counts days that are not compared here. */
  range: Baseline;
  /** Compared values on the near side of this one, out of `of`. */
  beyond: number;
  of: number;
  distance: number;
}

export type NoValuesReason = 'none' | 'clock' | 'running' | 'gap';

export type StandOutState =
  | { kind: 'no-values'; reason: NoValuesReason; notCompared: readonly NotCompared[] }
  | { kind: 'needs-history'; missing: number; notCompared: readonly NotCompared[] }
  | { kind: 'compared'; items: readonly StandOutItem[]; total: number; compared: readonly StandOutKey[]; notCompared: readonly NotCompared[]; mayStillRun: boolean };

interface Candidate {
  key: StandOutKey;
  value: number;
  earlier: readonly number[];
}

export interface StandOutDay {
  day: string;
  keys: readonly StandOutKey[];
  total: number;
}

export interface StandOutJudge {
  at(index: number): StandOutState;
  /** Days before `before` with something that stood out, newest first. */
  history(before: string): StandOutDay[];
}

/** Judges any of `days`, reading each night's recording once. */
export function standOutJudge(days: readonly DayRecord[]): StandOutJudge {
  const nights = new Map<number, NightState>();
  const nightAt = (index: number): NightState => {
    const known = nights.get(index);
    if (known !== undefined) return known;
    const state = nightStateAt(days, index);
    nights.set(index, state);
    return state;
  };

  const problemAt = (index: number, day: DayRecord, key: StandOutKey): Exclude<NotComparedReason, 'history'> | null => {
    if (day.flags.includes(CLOCK_OFFSET)) return 'clock';
    if (metricValue(day, key) === null) return 'none';
    if (STAND_OUT_SPAN[key] === 'day') {
      if (index === days.length - 1) return 'notOver';
      return day.flags.includes(PARTIAL_DAY) ? 'gap' : null;
    }
    if (key === 'asleepH' && day.sleep.periods.some((p) => !p.nap && p.source === 'manual')) return 'typed';
    const night = nightAt(index);
    if (night === 'open') return 'notOver';
    if (night === 'cut' || night === 'none') return 'gap';
    if (key === 'hrv' && (day.hrv.coverage ?? 0) < STAND_OUT_MIN_HRV_COVERAGE) return 'signal';
    if (key === 'asleepH' && (day.sleep.stages?.reason ?? null) !== null) return 'signal';
    return null;
  };

  /** The days of the normal range that can be compared: the same band and calculation, completely recorded, not too long ago. */
  const earlierValues = (index: number, day: DayRecord, key: StandOutKey): number[] => {
    const oldest = addDays(day.day, -STAND_OUT_LOOKBACK_DAYS);
    const calculation = calculationOf(day, key);
    const from = Math.max(0, index - BASELINE_DAYS);
    const comparable = days
      .slice(from, index)
      .filter((earlier, k) => earlier.day >= oldest && earlier.deviceId === day.deviceId && calculationOf(earlier, key) === calculation && problemAt(from + k, earlier, key) === null);
    return baselineValues([...comparable, day], comparable.length, key);
  };

  const at = (index: number): StandOutState => {
    const day = days[index];
    if (day === undefined) return { kind: 'no-values', reason: 'none', notCompared: [] };
    const candidates: Candidate[] = [];
    const notCompared: NotCompared[] = [];
    for (const key of STAND_OUT_KEYS) {
      const problem = problemAt(index, day, key);
      const value = metricValue(day, key);
      if (problem !== null || value === null) {
        notCompared.push({ key, reason: problem ?? 'none', missing: 0 });
        continue;
      }
      const earlier = earlierValues(index, day, key);
      if (earlier.length < MIN_BASELINE_NIGHTS) notCompared.push({ key, reason: 'history', missing: MIN_BASELINE_NIGHTS - earlier.length });
      else candidates.push({ key, value, earlier });
    }
    if (candidates.length === 0) return nothingCompared(notCompared);
    const readings = candidates.map(({ key, value, earlier }): StandOutReading<StandOutKey> => ({ key, value, earlier, minSpread: minSpread(key, earlier), skewed: SKEWED.has(key) }));
    const { findings, total } = standOuts(readings, STAND_OUT_KEYS.length);
    const items = findings.flatMap(({ key, direction, distance }): StandOutItem[] => {
      const candidate = candidates.find((c) => c.key === key);
      const range = baselineAt(days, index, key);
      if (candidate === undefined || range === null) return [];
      const { value, earlier } = candidate;
      const beyond = earlier.filter((v) => (direction === 'above' ? v < value : v > value)).length;
      return [{ key, span: STAND_OUT_SPAN[key], direction, value, range, beyond, of: earlier.length, distance }];
    });
    return { kind: 'compared', items, total, compared: candidates.map((c) => c.key), notCompared, mayStillRun: nightAt(index) === 'fresh' };
  };

  const history = (before: string): StandOutDay[] => {
    const out: StandOutDay[] = [];
    for (let i = days.length - 1; i >= 0; i--) {
      const day = days[i];
      if (day === undefined || day.day >= before) continue;
      const state = at(i);
      if (state.kind === 'compared' && state.total > 0) out.push({ day: day.day, keys: state.items.map((item) => item.key), total: state.total });
    }
    return out;
  };

  return { at, history };
}

function nothingCompared(notCompared: readonly NotCompared[]): StandOutState {
  const waiting = notCompared.filter((n) => n.reason === 'history').map((n) => n.missing);
  if (waiting.length > 0) return { kind: 'needs-history', missing: Math.min(...waiting), notCompared };
  const has = (wanted: NotComparedReason): boolean => notCompared.some((n) => n.reason === wanted && (wanted === 'clock' || STAND_OUT_SPAN[n.key] === 'night'));
  const reason: NoValuesReason = has('clock') ? 'clock' : has('notOver') ? 'running' : has('gap') ? 'gap' : 'none';
  return { kind: 'no-values', reason, notCompared };
}

export function standOutAt(days: readonly DayRecord[], index: number): StandOutState {
  return standOutJudge(days).at(index);
}

export function standOutHistory(days: readonly DayRecord[], before: string): StandOutDay[] {
  return standOutJudge(days).history(before);
}
