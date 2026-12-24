import { DEFAULT_CALIBRATION, explainSleepNeed, strainNeedMs } from '@openhoop/analytics';
import type { Calibration } from '@openhoop/analytics';
import { minuteOfDay } from '../engine/calendar';
import type { DayRecord, SleepPeriodRecord } from '../store/types';
import { MAIN_NIGHT_LATEST_TOD_S, ONGOING_GAP_S } from '../thresholds';

export interface NightNeedInputs {
  debtMs: number;
  load: number;
  napMs: number;
}

export function nextNightNeedInputs(day: DayRecord | null): NightNeedInputs {
  if (day === null) return { debtMs: 0, load: 0, napMs: 0 };
  return {
    debtMs: day.sleep.debt.value === null ? 0 : Math.round(day.sleep.debt.value * 1000),
    load: day.load.value ?? 0,
    napMs: day.sleep.periods.reduce((sum, p) => (p.nap ? sum + p.asleepS * 1000 : sum), 0),
  };
}

export interface NeedBreakdown {
  totalS: number;
  baselineS: number;
  loadS: number;
  debtS: number;
  debtKnown: boolean;
  napsS: number;
  otherS: number;
  load: number | null;
  napCount: number;
}

const OTHER_TOLERANCE_S = 60;

/** Rebuilds the stored need, which is for the night that ended this day: baseline + the previous day's debt + its load need - its naps. */
export function needBreakdown(days: readonly DayRecord[], index: number, calibration: Calibration = DEFAULT_CALIBRATION): NeedBreakdown | null {
  const day = days[index];
  const total = day?.sleep.need.value ?? null;
  if (day === undefined || total === null) return null;
  const previous = index > 0 ? days[index - 1] : undefined;
  const baselineS = calibration.sleepBaselineMs / 1000;
  const debtS = previous?.sleep.debt.value ?? 0;
  const load = previous?.load.value ?? null;
  const loadS = strainNeedMs(load ?? 0, calibration) / 1000;
  const naps = previous?.sleep.periods.filter((p) => p.nap) ?? [];
  const napsS = naps.reduce((sum, p) => sum + p.asleepS, 0);
  const modelled = Math.max(0, baselineS + debtS + loadS - napsS);
  const other = total - modelled;
  return {
    totalS: total,
    baselineS,
    loadS,
    debtS,
    debtKnown: previous !== undefined && previous.sleep.debt.value !== null,
    napsS,
    otherS: Math.abs(other) < OTHER_TOLERANCE_S ? 0 : other,
    load,
    napCount: naps.length,
  };
}

export function tonightSourceIndex(days: readonly DayRecord[], index: number): number | null {
  const day = days[index];
  if (day === undefined) return null;
  const ownNight = day.sleep.periods.some((p) => !p.nap);
  const beforeCutoff = minuteOfDay(day.end - 1, day.tzOffsetS) * 60 < MAIN_NIGHT_LATEST_TOD_S;
  if (index === days.length - 1 && !ownNight && beforeCutoff) return index > 0 ? index - 1 : null;
  return index;
}

function startsTonight(period: SleepPeriodRecord, day: DayRecord): boolean {
  return period.offset >= day.end - ONGOING_GAP_S && minuteOfDay(period.onset, day.tzOffsetS) * 60 >= MAIN_NIGHT_LATEST_TOD_S;
}

export function tonightNeed(days: readonly DayRecord[], index: number, calibration: Calibration = DEFAULT_CALIBRATION): NeedBreakdown | null {
  const at = tonightSourceIndex(days, index);
  const found = at === null ? undefined : days[at];
  if (found === undefined || (found.sleep.need.value === null && found.sleep.need.reason !== 'no-sleep')) return null;
  const newest = at === days.length - 1;
  const day = newest ? { ...found, sleep: { ...found.sleep, periods: found.sleep.periods.filter((p) => !(p.nap && startsTonight(p, found))) } } : found;
  const carried = nextNightNeedInputs(day);
  const load = day.load.value ?? (index === days.length - 1 ? (day.loadSoFar ?? null) : null);
  const need = explainSleepNeed({ ...carried, load: load ?? 0 }, calibration);
  return {
    totalS: need.totalMs / 1000,
    baselineS: need.baselineMs / 1000,
    loadS: need.strainMs / 1000,
    debtS: need.debtMs / 1000,
    debtKnown: day.sleep.debt.value !== null,
    napsS: need.napMs / 1000,
    otherS: 0,
    load,
    napCount: day.sleep.periods.filter((p) => p.nap).length,
  };
}

export function tonightNeedS(days: readonly DayRecord[], index: number, calibration: Calibration = DEFAULT_CALIBRATION): number | null {
  return tonightNeed(days, index, calibration)?.totalS ?? null;
}
