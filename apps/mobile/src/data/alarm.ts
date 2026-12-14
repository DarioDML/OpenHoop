import { MIN_ALARM_LEAD_S } from '@openhoop/protocol';

export type AlarmMode = 'exact' | 'goal' | 'window';

export const ALARM_MODES: readonly AlarmMode[] = ['exact', 'goal', 'window'];
export const WINDOW_CHOICES_MIN: readonly number[] = [15, 30, 45];

export const EVERY_DAY: readonly number[] = [0, 1, 2, 3, 4, 5, 6];
export const MONDAY_FIRST: readonly number[] = [1, 2, 3, 4, 5, 6, 0];

export interface AlarmPlan {
  enabled: boolean;
  minutes: number;
  mode: AlarmMode;
  windowMin: number;
  days: readonly number[];
  skip: string | null;
  oneDay: OneDayTime | null;
}

/** Another time for the ring of one date; the weekly time and days stay as they are. */
export interface OneDayTime {
  date: string;
  minutes: number;
}

export interface WakeOverride {
  date: string;
  minutes: number | null;
}

export interface ArmedAlarm {
  wakeAt: number;
  armedAt: number;
  confirmed: boolean;
  rangEarlyAt: number | null;
}

export const ALARM_PLAN_KEY = 'alarm.plan';
export const DEFAULT_ALARM_PLAN: AlarmPlan = { enabled: false, minutes: 7 * 60, mode: 'exact', windowMin: 30, days: EVERY_DAY, skip: null, oneDay: null };
const DAY_MIN = 1440;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const ARMED_ALARM_PREFIX = 'alarm.armed.';

export function armedAlarmKey(deviceId: number): string {
  return `${ARMED_ALARM_PREFIX}${deviceId}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseJson(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function isMode(value: unknown): value is AlarmMode {
  return typeof value === 'string' && (ALARM_MODES as readonly string[]).includes(value);
}

function parseDays(value: unknown): readonly number[] {
  if (!Array.isArray(value)) return EVERY_DAY;
  const days = EVERY_DAY.filter((day) => value.includes(day));
  return days.length === 0 || value.some((day) => !EVERY_DAY.includes(day)) ? EVERY_DAY : days;
}

function isDayMinutes(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < DAY_MIN;
}

function parseOneDay(value: unknown): OneDayTime | null {
  if (!isRecord(value) || typeof value.date !== 'string' || !ISO_DATE.test(value.date) || !isDayMinutes(value.minutes)) return null;
  return { date: value.date, minutes: value.minutes };
}

export function parseAlarmPlan(raw: string | null): AlarmPlan {
  const value = parseJson(raw);
  if (!isRecord(value)) return DEFAULT_ALARM_PLAN;
  const { enabled, minutes, mode, windowMin, days, skip, oneDay } = value;
  if (typeof enabled !== 'boolean' || !isDayMinutes(minutes)) return DEFAULT_ALARM_PLAN;
  if (!isMode(mode) || typeof windowMin !== 'number' || !WINDOW_CHOICES_MIN.includes(windowMin)) return DEFAULT_ALARM_PLAN;
  return { enabled, minutes, mode, windowMin, days: parseDays(days), skip: typeof skip === 'string' && ISO_DATE.test(skip) ? skip : null, oneDay: parseOneDay(oneDay) };
}

export function serializeAlarmPlan(plan: AlarmPlan): string {
  return JSON.stringify({ enabled: plan.enabled, minutes: plan.minutes, mode: plan.mode, windowMin: plan.windowMin, days: plan.days, skip: plan.skip, oneDay: plan.oneDay });
}

export function toggleDay(days: readonly number[], day: number): readonly number[] {
  const next = days.includes(day) ? days.filter((d) => d !== day) : [...days, day];
  return next.length === 0 ? days : EVERY_DAY.filter((d) => next.includes(d));
}

export function sameDays(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((day) => b.includes(day));
}

export function parseArmedAlarm(raw: string | null): ArmedAlarm | null {
  const value = parseJson(raw);
  if (!isRecord(value)) return null;
  const { wakeAt, armedAt, confirmed, rangEarlyAt } = value;
  if (typeof wakeAt !== 'number' || typeof armedAt !== 'number' || !Number.isFinite(wakeAt) || !Number.isFinite(armedAt) || wakeAt <= 0 || armedAt <= 0) return null;
  if (confirmed !== undefined && typeof confirmed !== 'boolean') return null;
  if (rangEarlyAt !== undefined && rangEarlyAt !== null && (typeof rangEarlyAt !== 'number' || !Number.isFinite(rangEarlyAt))) return null;
  return { wakeAt, armedAt, confirmed: confirmed ?? true, rangEarlyAt: rangEarlyAt ?? null };
}

export function serializeArmedAlarm(armed: ArmedAlarm): string {
  return JSON.stringify({ wakeAt: armed.wakeAt, armedAt: armed.armedAt, confirmed: armed.confirmed, rangEarlyAt: armed.rangEarlyAt });
}

const SAME_MORNING_S = 12 * 3600;
const SHOW_RANG_S = 18 * 3600;

export function confirmedAlarm(armed: ArmedAlarm | null, nowS: number): ArmedAlarm | null {
  return armed !== null && armed.confirmed && armed.wakeAt > nowS ? armed : null;
}

export function rangForThisAlarm(armed: ArmedAlarm): boolean {
  return armed.rangEarlyAt !== null && armed.rangEarlyAt <= armed.wakeAt && armed.wakeAt - armed.rangEarlyAt < SAME_MORNING_S;
}

export function rangEarly(armed: ArmedAlarm | null, nowS: number): number | null {
  return armed !== null && armed.rangEarlyAt !== null && nowS - armed.rangEarlyAt < SHOW_RANG_S ? armed.rangEarlyAt : null;
}

export function followingWakeAt(minutes: number, wakeAt: number, days: readonly number[] = EVERY_DAY, overrides: readonly WakeOverride[] = []): number {
  return nextWakeAt(minutes, new Date((wakeAt + MIN_ALARM_LEAD_S) * 1000), days, overrides);
}

export function shiftMinutes(minutes: number, delta: number): number {
  return (((minutes + delta) % DAY_MIN) + DAY_MIN) % DAY_MIN;
}

const DAYS_AHEAD = 8;

function pad(n: number): string {
  return n.toString().padStart(2, '0');
}

export function localDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function minutesOn(day: Date, minutes: number, days: readonly number[], overrides: readonly WakeOverride[]): number | null {
  const date = localDate(day);
  const override = overrides.find((o) => o.date === date);
  if (override !== undefined) return override.minutes;
  return days.includes(day.getDay()) ? minutes : null;
}

export function nextWakeAt(minutes: number, now: Date, days: readonly number[] = EVERY_DAY, overrides: readonly WakeOverride[] = []): number {
  const earliest = now.getTime() / 1000 + MIN_ALARM_LEAD_S;
  const ringDays = days.length === 0 ? EVERY_DAY : days;
  for (let add = 0; add <= DAYS_AHEAD; add++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + add, 12, 0, 0, 0);
    const at = minutesOn(day, minutes, ringDays, overrides);
    if (at === null) continue;
    const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + add, Math.floor(at / 60), at % 60, 0, 0);
    if (target.getTime() / 1000 >= earliest) return Math.floor(target.getTime() / 1000);
  }
  const fallback = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, Math.floor(minutes / 60), minutes % 60, 0, 0);
  return Math.floor(fallback.getTime() / 1000);
}

export function scheduledAt(wakeAt: number, minutes: number, days: readonly number[] = EVERY_DAY, overrides: readonly WakeOverride[] = []): boolean {
  const date = new Date(wakeAt * 1000);
  return minutesOn(date, minutes, days.length === 0 ? EVERY_DAY : days, overrides) === localMinutes(wakeAt);
}

export const COMING_MORNING_S = 24 * 3600;

export interface AlarmWake {
  wakeAt: number;
  minutes: number;
}

/** The latest the band wakes you on its next ring (the end of a smart-wake window), or null when the alarm is off or does not ring within a day. */
/** The wake overrides with the plan's one-day time and skipped ring added: a skip wins over a one-day time, and both win over any other override for that date. */
export function planOverrides(plan: AlarmPlan, overrides: readonly WakeOverride[] = []): readonly WakeOverride[] {
  const own: readonly WakeOverride[] = [...(plan.skip === null ? [] : [{ date: plan.skip, minutes: null }]), ...(plan.oneDay === null || plan.oneDay.date === plan.skip ? [] : [plan.oneDay])];
  return own.length === 0 ? overrides : [...overrides.filter((o) => own.every((mine) => mine.date !== o.date)), ...own];
}

/** The next ring still to come; a ring the band already gave early this morning counts as done. */
function dueWake(plan: AlarmPlan, now: Date, overrides: readonly WakeOverride[], armed: ArmedAlarm | null): number {
  const wakeAt = nextWakeAt(plan.minutes, now, plan.days, overrides);
  const rang = armed !== null && armed.wakeAt > now.getTime() / 1000 ? armed.rangEarlyAt : null;
  return rang !== null && rang <= wakeAt && wakeAt - rang < SAME_MORNING_S ? followingWakeAt(plan.minutes, wakeAt, plan.days, overrides) : wakeAt;
}

/** The next ring, with the plan's skip applied. */
export function nextRing(plan: AlarmPlan, now: Date, overrides: readonly WakeOverride[] = [], armed: ArmedAlarm | null = null): AlarmWake {
  const wakeAt = dueWake(plan, now, planOverrides(plan, overrides), armed);
  return { wakeAt, minutes: localMinutes(wakeAt) };
}

/** When the skipped ring would have rung, while that is still to come; null when nothing is skipped any more. */
export function activeSkip(plan: AlarmPlan, now: Date, overrides: readonly WakeOverride[] = []): number | null {
  if (plan.skip === null) return null;
  const at = wakeAtOn(plan.skip, plan.oneDay?.date === plan.skip ? plan.oneDay.minutes : usualMinutes(plan, plan.skip, overrides));
  return at !== null && at > now.getTime() / 1000 ? at : null;
}

/** When the band would ring at these minutes on this date, in the phone's time zone. */
export function wakeAtOn(date: string, minutes: number): number | null {
  const [year, month, day] = date.split('-').map(Number);
  if (year === undefined || month === undefined || day === undefined) return null;
  return Math.floor(new Date(year, month - 1, day, Math.floor(minutes / 60), minutes % 60, 0, 0).getTime() / 1000);
}

/** The time that date has without the plan's one-day time. */
export function usualMinutes(plan: AlarmPlan, date: string, overrides: readonly WakeOverride[] = []): number {
  return overrides.find((o) => o.date === date)?.minutes ?? plan.minutes;
}

/** The plan with another time for one date; the date's usual time takes the one-day time away again. */
export function withOneDayTime(plan: AlarmPlan, date: string, minutes: number, overrides: readonly WakeOverride[] = []): AlarmPlan {
  return { ...plan, oneDay: minutes === usualMinutes(plan, date, overrides) ? null : { date, minutes } };
}

/** The ring with a one-day time, while it is still to come and not skipped. */
export function activeOneDay(plan: AlarmPlan, now: Date, overrides: readonly WakeOverride[] = []): { wakeAt: number; usual: number } | null {
  if (plan.oneDay === null || plan.oneDay.date === plan.skip) return null;
  const wakeAt = wakeAtOn(plan.oneDay.date, plan.oneDay.minutes);
  return wakeAt !== null && wakeAt > now.getTime() / 1000 ? { wakeAt, usual: usualMinutes(plan, plan.oneDay.date, overrides) } : null;
}

/** Until when a skip or one-day time must stay as it is, because this morning already rang and changing it could ring the same morning again; null when it is free to change. */
export function heldUntil(plan: AlarmPlan, now: Date, overrides: readonly WakeOverride[] = [], armed: ArmedAlarm | null = null): number | null {
  const nowS = now.getTime() / 1000;
  if (plan.oneDay !== null && plan.oneDay.date !== plan.skip) {
    const changed = wakeAtOn(plan.oneDay.date, plan.oneDay.minutes);
    const usual = wakeAtOn(plan.oneDay.date, usualMinutes(plan, plan.oneDay.date, overrides));
    if (changed !== null && usual !== null && changed <= nowS && usual > nowS) return usual;
  }
  const scheduled = nextWakeAt(plan.minutes, now, plan.days, planOverrides(plan, overrides));
  return scheduled < nextRing(plan, now, overrides, armed).wakeAt ? scheduled : null;
}

/** The one-day time as long as its weekday is still a ring day. */
export function oneDayFor(oneDay: OneDayTime | null, days: readonly number[]): OneDayTime | null {
  const noon = oneDay === null ? null : wakeAtOn(oneDay.date, DAY_MIN / 2);
  return noon !== null && days.includes(new Date(noon * 1000).getDay()) ? oneDay : null;
}

/** Whether the band can still be set to ring at that moment. */
export function canStillRing(wakeAt: number | null, now: Date): boolean {
  return wakeAt !== null && wakeAt >= now.getTime() / 1000 + MIN_ALARM_LEAD_S;
}

/** The plan with its next ring skipped; the weekly days stay as they are. */
export function skipNext(plan: AlarmPlan, now: Date, overrides: readonly WakeOverride[] = [], armed: ArmedAlarm | null = null): AlarmPlan {
  return { ...plan, skip: localDate(new Date(nextRing({ ...plan, skip: null }, now, overrides, armed).wakeAt * 1000)) };
}

export function comingAlarmWake(plan: AlarmPlan, now: Date, overrides: readonly WakeOverride[] = []): AlarmWake | null {
  if (!plan.enabled) return null;
  const wakeAt = nextWakeAt(plan.minutes, now, plan.days, planOverrides(plan, overrides));
  if (wakeAt - now.getTime() / 1000 > COMING_MORNING_S) return null;
  return { wakeAt, minutes: localMinutes(wakeAt) };
}

export type AlarmTask = { kind: 'arm'; wakeAt: number } | { kind: 'cancel' } | { kind: 'none' };

export function alarmTask(plan: AlarmPlan, armed: ArmedAlarm | null, now: Date, given: readonly WakeOverride[] = []): AlarmTask {
  const overrides = planOverrides(plan, given);
  const nowS = now.getTime() / 1000;
  const live = armed !== null && armed.wakeAt > nowS ? armed : null;
  if (!plan.enabled) return live === null ? { kind: 'none' } : { kind: 'cancel' };
  const wakeAt = dueWake(plan, now, overrides, live);
  if (live !== null && live.confirmed && live.wakeAt <= wakeAt && scheduledAt(live.wakeAt, plan.minutes, plan.days, overrides)) return { kind: 'none' };
  return { kind: 'arm', wakeAt };
}

function localMinutes(unixS: number): number {
  const date = new Date(unixS * 1000);
  return date.getHours() * 60 + date.getMinutes();
}
