import type { DayRecord } from '@openhoop/core';

import { rangForThisAlarm, type AlarmMode, type AlarmPlan, type ArmedAlarm } from './alarm';
import { mainNightSpan } from './dailyDerived';
import { visibleReadiness } from './derived';
import { READINESS_HIGH } from './readinessDerived';
import { tonightNeedS } from './sleepDerived';
import type { SleepGoal } from './userData';

export const CHECK_EVERY_S = 300;
export const LEAVE_TO_BAND_S = 120;
export const LIGHT_THRESHOLD = 0.6;
export const LIGHT_EPOCHS = 2;
export const FRESH_S = 10 * 60;
export const SLEEP_GOAL_FRACTION: Readonly<Record<SleepGoal, number>> = { peak: 1.0, plan: 0.85, getBy: 0.7 };
export const HIGH_FREQ_SYNC_LEAD_S = 2 * 3600;
export const WAKE_SLOP_S = 120;

export interface RecentEpoch {
  t: number;
  wake: number;
  light: number;
}

export interface SmartWakeInput {
  mode: Exclude<AlarmMode, 'exact'>;
  wakeAt: number;
  windowMin: number;
  nowS: number;
  recent: readonly RecentEpoch[] | null;
  awake: boolean;
  asleepS: number | null;
  needS: number | null;
  sleepGoal?: SleepGoal | null;
  readiness?: number | null;
}

export type SmartWakeDecision =
  | { kind: 'ring'; reason: 'light' | 'goal' | 'awake' }
  | { kind: 'check'; at: number }
  | { kind: 'band' };

export function windowStart(wakeAt: number, windowMin: number): number {
  return wakeAt - windowMin * 60;
}

function notDeep(recent: readonly RecentEpoch[] | null, nowS: number): boolean {
  if (recent === null || recent.length < LIGHT_EPOCHS) return false;
  const last = recent.slice(-LIGHT_EPOCHS);
  const newest = last[last.length - 1];
  if (newest === undefined || newest.t < nowS - FRESH_S) return false;
  const score = last.reduce((sum, epoch) => sum + epoch.wake + epoch.light, 0) / last.length;
  return score >= LIGHT_THRESHOLD;
}

export function goalNeedS(needS: number | null, sleepGoal: SleepGoal | null | undefined): number | null {
  return needS === null ? null : needS * SLEEP_GOAL_FRACTION[sleepGoal ?? 'peak'];
}

export function isHighFreqSyncWindow(wakeAt: number, nowS: number): boolean {
  return wakeAt - HIGH_FREQ_SYNC_LEAD_S <= nowS && nowS < wakeAt;
}

export function phoneMayRing(wakeAt: number, nowS: number): boolean {
  return nowS < wakeAt - WAKE_SLOP_S;
}

function tonightsOwnDay(days: readonly DayRecord[], nightOnsetS: number | null): DayRecord | null {
  const newest = days.at(-1);
  if (newest === undefined || nightOnsetS === null) return null;
  const own = mainNightSpan(newest);
  return own !== null && own.offset >= nightOnsetS ? newest : null;
}

export function smartWakeNeedS(days: readonly DayRecord[], nightOnsetS: number | null): number | null {
  const own = tonightsOwnDay(days, nightOnsetS);
  if (own !== null) return own.sleep.need.value;
  return days.length === 0 ? null : tonightNeedS(days, days.length - 1);
}

export function smartWakeReadiness(days: readonly DayRecord[], nightOnsetS: number | null): number | null {
  const own = tonightsOwnDay(days, nightOnsetS);
  return own === null ? null : visibleReadiness(own).value;
}

export function readinessLooksHigh(readiness: number | null | undefined): boolean {
  return readiness !== null && readiness !== undefined && readiness >= READINESS_HIGH;
}

export function smartWakeDecision(input: SmartWakeInput): SmartWakeDecision {
  const { mode, wakeAt, nowS } = input;
  const lastChance = wakeAt - Math.max(LEAVE_TO_BAND_S, WAKE_SLOP_S);
  if (nowS >= lastChance) return { kind: 'band' };
  const start = windowStart(wakeAt, input.windowMin);
  if (nowS < start) return { kind: 'check', at: start };
  if (input.awake) return { kind: 'ring', reason: 'awake' };
  const settled = notDeep(input.recent, nowS);
  if (mode === 'window' && settled && readinessLooksHigh(input.readiness)) return { kind: 'ring', reason: 'light' };
  const needS = goalNeedS(input.needS, input.sleepGoal);
  if (mode === 'goal' && settled && input.asleepS !== null && needS !== null && input.asleepS >= needS) return { kind: 'ring', reason: 'goal' };
  return { kind: 'check', at: Math.min(nowS + CHECK_EVERY_S, lastChance) };
}

export const REARM_AFTER_S = 180;
export const MIN_DELAY_S = 60;

export type WakeJob = { kind: 'smart'; at: number } | { kind: 'rearm'; at: number };

/**
 * What the phone should wake up for next. A smart alarm checks the night from its window start. Every other alarm,
 * and a smart one the band will ring itself, gets a short wake after the ring, because the band holds one alarm and
 * only a sync can set the next one.
 */
export function wakeJob(plan: AlarmPlan, armed: ArmedAlarm | null, nowS: number, available: boolean): WakeJob | null {
  if (!available || !plan.enabled || armed === null || !armed.confirmed || armed.wakeAt <= nowS) return null;
  if (plan.mode !== 'exact' && !rangForThisAlarm(armed)) return { kind: 'smart', at: Math.max(nowS + MIN_DELAY_S, windowStart(armed.wakeAt, plan.windowMin)) };
  return { kind: 'rearm', at: armed.wakeAt + REARM_AFTER_S };
}

export function rearmDue(plan: AlarmPlan, armed: ArmedAlarm | null, nowS: number): boolean {
  return plan.enabled && armed !== null && armed.confirmed && armed.wakeAt <= nowS;
}
