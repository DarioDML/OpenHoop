import type { DayRecord } from '@openhoop/core';

import { addDays, visibleReadiness } from '@/data/derived';
import type { StealthMetric } from '@/data/stealth';
import type { NotificationPrefs } from '@/data/userData';
import { planWeek, type PlanGoal, type PlanInput as WeekInput, type WeeklyPlan } from '@/data/weeklyPlan';

export const DIGEST_CLOCK = '07:00';
export const COACH_CHECKIN_CLOCK = '19:00';
export const DATA_AT_RISK_DAYS = 2;
export const COPY_REMINDER_DAYS = 30;
export const COPY_REMINDER_CLOCK = '10:00';
export const DIGEST_HORIZON_DAYS = 3;
export const SYNC_ALERT_GAP_MS = 6 * 3_600_000;
export const BATTERY_SILENCE_PERCENT = 15;
export const BATTERY_SILENCE_MS = 12 * 3_600_000;
export const INBOX_LIMIT = 50;
export const SENT_LIMIT = 100;
const DAY_MS = 86_400_000;

export interface DigestFacts {
  readiness: number | null;
  sleepScore: number | null;
  load: number | null;
  hidden?: true;
}

const NIGHT_OVER_S = 45 * 60;

/** A night that still ran when the band was last read may go on, so its scores are not final. */
export function nightOver(record: DayRecord, lastSyncAt: number | null): boolean {
  if (lastSyncAt === null) return true;
  return record.sleep.periods.every((period) => period.nap || lastSyncAt - period.offset >= NIGHT_OVER_S);
}

export function digestFacts(days: readonly DayRecord[], now: Date, lastSyncAt: number | null = null, hidden: readonly StealthMetric[] = []): (day: string) => DigestFacts | null {
  const byDay = new Map(days.map((record) => [record.day, record]));
  const shown = (metric: StealthMetric, value: number | null): number | null => (hidden.includes(metric) ? null : value);
  const masked = hidden.some((metric) => metric === 'readiness' || metric === 'sleepScore' || metric === 'load');
  return (day) => {
    const record = byDay.get(day);
    if (record === undefined) return null;
    const yesterday = byDay.get(addDays(day, -1));
    const final = nightOver(record, lastSyncAt);
    const facts: DigestFacts = {
      readiness: final ? shown('readiness', visibleReadiness(record).value) : null,
      sleepScore: final ? shown('sleepScore', record.sleep.score.value) : null,
      load: yesterday !== undefined && yesterday.end * 1000 <= now.getTime() ? shown('load', yesterday.load.value) : null,
    };
    return masked ? { ...facts, hidden: true } : facts;
  };
}

export function maskDigest(alert: AlertPayload, hidden: readonly StealthMetric[]): AlertPayload {
  if (alert.kind !== 'digest') return alert;
  const masked = hidden.filter((metric) => metric === 'readiness' || metric === 'sleepScore' || metric === 'load');
  if (masked.length === 0) return alert;
  return {
    ...alert,
    readiness: masked.includes('readiness') ? null : alert.readiness,
    sleepScore: masked.includes('sleepScore') ? null : alert.sleepScore,
    load: masked.includes('load') ? null : alert.load,
    hidden: true,
  };
}

export const GOAL_KINDS = ['load', 'sleep', 'strength'] as const;
export type GoalKind = (typeof GOAL_KINDS)[number];

export interface GoalFact {
  goal: GoalKind;
  week: string;
  count: number;
  target: number;
  scoreMin: number | null;
}

const ALERT_GOAL: Readonly<Partial<Record<PlanGoal, GoalKind>>> = { loadDays: 'load', sleepScore: 'sleep', strength: 'strength' };

const GOAL_SCORE: Readonly<Partial<Record<GoalKind, StealthMetric>>> = { load: 'load', sleep: 'sleepScore' };

/** Goal alerts about a score Stealth mode hides wait until it is shown again. */
export function shownGoalFacts(facts: readonly GoalFact[], hidden: readonly StealthMetric[]): GoalFact[] {
  return facts.filter((fact) => {
    const score = GOAL_SCORE[fact.goal];
    return score === undefined || !hidden.includes(score);
  });
}

export function goalFacts(plan: WeeklyPlan | null, input: WeekInput): GoalFact[] {
  if (plan === null) return [];
  const week = planWeek(plan, input);
  const facts: GoalFact[] = [];
  for (const progress of week.goals) {
    const goal = ALERT_GOAL[progress.goal];
    if (goal === undefined || progress.state !== 'met' || progress.target === 0) continue;
    facts.push({ goal, week: week.start, count: progress.done, target: progress.target, scoreMin: progress.goal === 'sleepScore' ? plan.sleepScoreMin : null });
  }
  return facts;
}

export interface StepsGoalFact {
  day: string;
  steps: number | null;
  stepsGoal: number | null;
}

export type AlertPayload =
  | ({ kind: 'digest'; day: string } & DigestFacts)
  | { kind: 'syncFailed' }
  | { kind: 'dataAtRisk'; days: number }
  | { kind: 'lowBattery'; percent: number; hours?: number }
  | ({ kind: 'goal' } & GoalFact)
  | { kind: 'windDown'; bed: number }
  | { kind: 'stepsGoal'; day: string; value: number; target: number }
  | { kind: 'coachCheckin'; day: string }
  | { kind: 'copyReminder'; days: number }
  | { kind: 'update'; version: string }
  | { kind: 'yearStory'; year: number; slides: number; days: number; short: boolean };

export type AlertKind = AlertPayload['kind'];
export type Alert = AlertPayload & { id: string; at: number };
export type InboxEntry = Alert & { read: boolean };

export interface YearStoryFact {
  year: number;
  slides: number;
  days: number;
  short: boolean;
}

export type YearStoryAnswer = { state: 'fact'; fact: YearStoryFact } | { state: 'none' } | { state: 'unknown' };

export interface PlanInput {
  now: Date;
  prefs: NotificationPrefs;
  pending: readonly Alert[];
  sent: readonly string[];
  factsFor: (day: string) => DigestFacts | null;
  lastSyncAt: number | null;
  watchBand: boolean;
  fresh?: readonly Alert[];
  goals?: readonly GoalFact[];
  steps?: readonly StepsGoalFact[];
  coachReady?: boolean;
  windDown?: WindDown | null;
  /** The newest copy that was saved or shared, and the wearer's choice; the reminder is on once there is a copy. */
  copy?: { lastAt: number | null; reminder: boolean | null } | null;
  battery?: BatteryReading | null;
  yearStory?: YearStoryAnswer;
}

export interface BatteryReading {
  percent: number;
  syncAt: number;
}

export interface WindDown {
  at: number;
  bed: number;
}

export function windDownAlert(windDown: WindDown | null | undefined, now: Date): Alert | null {
  if (windDown === null || windDown === undefined || windDown.at <= now.getTime()) return null;
  return { kind: 'windDown', id: `wind:${windDown.at}`, at: windDown.at, bed: windDown.bed };
}

function pad(n: number): string {
  return n.toString().padStart(2, '0');
}

export function localDay(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function clockMinutes(clock: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(clock);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function atMinutes(date: Date, minutes: number, dayOffset = 0): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + dayOffset, Math.floor(minutes / 60), minutes % 60);
}

export function isQuiet(date: Date, quietStart: string, quietEnd: string): boolean {
  const start = clockMinutes(quietStart);
  const end = clockMinutes(quietEnd);
  if (start === null || end === null || start === end) return false;
  const minute = date.getHours() * 60 + date.getMinutes();
  return start < end ? minute >= start && minute < end : minute >= start || minute < end;
}

export function outOfQuiet(date: Date, prefs: Pick<NotificationPrefs, 'quietStart' | 'quietEnd'>): Date {
  if (!isQuiet(date, prefs.quietStart, prefs.quietEnd)) return date;
  const end = clockMinutes(prefs.quietEnd);
  if (end === null) return date;
  const sameDay = atMinutes(date, end);
  return sameDay.getTime() > date.getTime() ? sameDay : atMinutes(date, end, 1);
}

export function planDigests(input: Pick<PlanInput, 'now' | 'prefs' | 'sent' | 'factsFor'>): Alert[] {
  const { now, prefs } = input;
  const digestAt = clockMinutes(DIGEST_CLOCK) ?? 7 * 60;
  const sent = new Set(input.sent);
  const out: Alert[] = [];
  for (let offset = 0; out.length < DIGEST_HORIZON_DAYS && offset <= DIGEST_HORIZON_DAYS + 1; offset += 1) {
    const at = outOfQuiet(atMinutes(now, digestAt, offset), prefs);
    if (at.getTime() <= now.getTime()) continue;
    const day = localDay(at);
    const id = `digest:${day}`;
    if (sent.has(id) || out.some((alert) => alert.id === id)) continue;
    const facts = input.factsFor(day) ?? { readiness: null, sleepScore: null, load: null };
    out.push({ kind: 'digest', id, at: at.getTime(), day, ...facts });
  }
  return out;
}

export function stepsGoalFacts(days: readonly DayRecord[], stepsGoal: number | null, now: Date): StepsGoalFact[] {
  const today = localDay(now);
  return days.filter((record) => record.day === today).map((record) => ({ day: record.day, steps: record.steps, stepsGoal }));
}

export function stepsGoalAlertId(day: string): string {
  return `steps:${day}`;
}

export function planStepsGoal(input: Pick<PlanInput, 'now' | 'prefs' | 'sent' | 'steps'>): Alert[] {
  const today = localDay(input.now);
  const out: Alert[] = [];
  for (const fact of input.steps ?? []) {
    if (fact.day !== today || fact.steps === null || fact.stepsGoal === null || fact.steps < fact.stepsGoal) continue;
    const id = stepsGoalAlertId(fact.day);
    if (input.sent.includes(id) || out.some((alert) => alert.id === id)) continue;
    const at = outOfQuiet(input.now, input.prefs);
    if (localDay(at) !== fact.day) continue;
    out.push({ kind: 'stepsGoal', id, at: at.getTime(), day: fact.day, value: fact.steps, target: fact.stepsGoal });
  }
  return out;
}

export function planCoachCheckin(input: Pick<PlanInput, 'now' | 'prefs' | 'sent' | 'coachReady'>): Alert | null {
  if (input.coachReady !== true) return null;
  const { now, prefs } = input;
  const minutes = clockMinutes(COACH_CHECKIN_CLOCK) ?? 19 * 60;
  for (let offset = 0; offset <= 1; offset += 1) {
    const slot = atMinutes(now, minutes, offset);
    const at = outOfQuiet(slot, prefs);
    if (at.getTime() <= now.getTime() || localDay(at) !== localDay(slot)) continue;
    const day = localDay(at);
    const id = `coach:${day}`;
    if (input.sent.includes(id)) continue;
    return { kind: 'coachCheckin', id, at: at.getTime(), day };
  }
  return null;
}

export function kindEnabled(prefs: NotificationPrefs, kind: AlertKind): boolean {
  switch (kind) {
    case 'digest':
      return prefs.morningDigest;
    case 'goal':
    case 'stepsGoal':
      return prefs.goals;
    case 'coachCheckin':
      return prefs.coachCheckins === true;
    case 'windDown':
      return true;
    case 'syncFailed':
    case 'dataAtRisk':
      return prefs.syncProblems;
    case 'lowBattery':
      return prefs.lowBattery !== false;
    case 'copyReminder':
      return true;
    case 'update':
      return prefs.appUpdates !== false;
    case 'yearStory':
      return prefs.yearStoryReady !== false;
  }
}

export function yearStoryAlertId(year: number): string {
  return `year-story:${year}`;
}

export function copyReminderId(lastAt: number, month: number): string {
  return `copy:${lastAt}:${month}`;
}

/** Once a month after the newest copy, at mid-morning outside quiet hours, until a new copy is made or the wearer turns it off. */
export function planCopyReminder(input: Pick<PlanInput, 'now' | 'prefs' | 'sent' | 'copy'>): Alert | null {
  const copy = input.copy;
  if (copy === null || copy === undefined || copy.lastAt === null || copy.reminder === false) return null;
  const { now, prefs } = input;
  const lastMs = copy.lastAt * 1000;
  const elapsed = Math.floor((now.getTime() - lastMs) / (COPY_REMINDER_DAYS * DAY_MS));
  const minutes = clockMinutes(COPY_REMINDER_CLOCK) ?? 10 * 60;
  for (let month = Math.max(1, elapsed); month <= Math.max(1, elapsed) + 1; month += 1) {
    const id = copyReminderId(copy.lastAt, month);
    if (input.sent.includes(id)) continue;
    const slot = atMinutes(new Date(lastMs + month * COPY_REMINDER_DAYS * DAY_MS), minutes);
    const at = outOfQuiet(new Date(Math.max(slot.getTime(), now.getTime())), prefs);
    return { kind: 'copyReminder', id, at: at.getTime(), days: Math.max(month * COPY_REMINDER_DAYS, Math.floor((at.getTime() - lastMs) / DAY_MS)) };
  }
  return null;
}

const YEAR_STORY_READY_DAY = 27;
const DECEMBER = 11;

/** Once per year from 27 December at the digest time, outside quiet hours, until 31 January; the previous year's story is the one in January. */
export function planYearStory(input: Pick<PlanInput, 'now' | 'prefs' | 'sent' | 'yearStory'>): Alert | null {
  const { now, prefs } = input;
  if (!prefs.enabled || !kindEnabled(prefs, 'yearStory') || input.yearStory?.state !== 'fact') return null;
  const yearStory = input.yearStory.fact;
  const month = now.getMonth();
  if (month !== DECEMBER && month !== 0) return null;
  const year = month === DECEMBER ? now.getFullYear() : now.getFullYear() - 1;
  const id = yearStoryAlertId(year);
  if (yearStory.year !== year || input.sent.includes(id)) return null;
  const ready = new Date(year, DECEMBER, YEAR_STORY_READY_DAY);
  if (now.getTime() < atMinutes(ready, 0, -DIGEST_HORIZON_DAYS).getTime()) return null;
  const end = new Date(year + 1, 1, 1);
  const minutes = clockMinutes(DIGEST_CLOCK) ?? 7 * 60;
  const from = now.getTime() > ready.getTime() ? now : ready;
  for (let offset = 0; offset <= 2; offset += 1) {
    const at = outOfQuiet(atMinutes(from, minutes, offset), prefs);
    if (at.getTime() >= end.getTime()) return null;
    if (at.getTime() <= now.getTime()) continue;
    return { kind: 'yearStory', id, at: at.getTime(), year, slides: yearStory.slides, days: yearStory.days, short: yearStory.short };
  }
  return null;
}

export function planDataAtRisk(input: Pick<PlanInput, 'now' | 'prefs' | 'sent' | 'lastSyncAt' | 'watchBand'>): Alert | null {
  const { now, prefs, lastSyncAt } = input;
  if (!input.watchBand || lastSyncAt === null) return null;
  const id = `risk:${lastSyncAt}`;
  if (input.sent.includes(id)) return null;
  const due = Math.max(lastSyncAt + DATA_AT_RISK_DAYS * DAY_MS, now.getTime());
  const at = outOfQuiet(new Date(due), prefs).getTime();
  const days = Math.max(DATA_AT_RISK_DAYS, Math.floor((at - lastSyncAt) / DAY_MS));
  return { kind: 'dataAtRisk', id, at, days };
}

export function batteryAlertId(lastSyncAt: number): string {
  return `battery:${lastSyncAt}`;
}

export function batteryWentQuiet(percent: number | null, lastSyncAtS: number | null, nowS: number): boolean {
  if (percent === null || lastSyncAtS === null) return false;
  return percent < BATTERY_SILENCE_PERCENT && (nowS - lastSyncAtS) * 1000 > BATTERY_SILENCE_MS;
}

export function planLowBattery(input: Pick<PlanInput, 'now' | 'prefs' | 'sent' | 'lastSyncAt' | 'watchBand' | 'battery'>): Alert | null {
  const { now, prefs, lastSyncAt, battery } = input;
  if (!prefs.enabled || !kindEnabled(prefs, 'lowBattery') || !input.watchBand || lastSyncAt === null) return null;
  if (battery === null || battery === undefined || battery.syncAt !== lastSyncAt || battery.percent >= BATTERY_SILENCE_PERCENT) return null;
  const id = batteryAlertId(lastSyncAt);
  if (input.sent.includes(id)) return null;
  const due = Math.max(lastSyncAt + BATTERY_SILENCE_MS + 1, now.getTime());
  const at = outOfQuiet(new Date(due), prefs).getTime();
  return { kind: 'lowBattery', id, at, percent: Math.round(battery.percent), hours: Math.round((at - lastSyncAt) / 3_600_000) };
}

function syncAlertTime(id: string): number | null {
  const match = /^sync:(\d+)$/.exec(id);
  return match ? Number(match[1]) : null;
}

export function syncFailedAlert(now: Date, prefs: NotificationPrefs, recentIds: readonly string[]): Alert | null {
  if (!prefs.enabled || !prefs.syncProblems) return null;
  const since = now.getTime() - SYNC_ALERT_GAP_MS;
  if (recentIds.some((id) => (syncAlertTime(id) ?? 0) > since)) return null;
  return { kind: 'syncFailed', id: `sync:${now.getTime()}`, at: outOfQuiet(now, prefs).getTime() };
}

export function updateAlert(now: Date, prefs: NotificationPrefs, version: string): Alert | null {
  if (!prefs.enabled || prefs.appUpdates === false) return null;
  return { kind: 'update', id: `update:${version}`, at: outOfQuiet(now, prefs).getTime(), version };
}

export function goalAlertId(fact: Pick<GoalFact, 'goal' | 'week'>): string {
  return `goal:${fact.goal}:${fact.week}`;
}

export function planGoals(input: Pick<PlanInput, 'now' | 'prefs' | 'sent' | 'pending' | 'goals'>): Alert[] {
  const known = new Set([...input.sent, ...input.pending.map((alert) => alert.id)]);
  const at = outOfQuiet(input.now, input.prefs).getTime();
  return (input.goals ?? [])
    .filter((fact) => fact.target > 0 && fact.count >= fact.target && !known.has(goalAlertId(fact)))
    .map((fact) => ({ kind: 'goal', id: goalAlertId(fact), at, ...fact }));
}

export function planAlerts(input: PlanInput): Alert[] {
  const { prefs, now } = input;
  const wind = windDownAlert(input.windDown, now);
  const dueWind = input.pending.filter((alert) => alert.kind === 'windDown' && alert.at <= now.getTime());
  if (!prefs.enabled) return [...dueWind, ...(wind === null ? [] : [wind])];
  const storyState = input.yearStory?.state ?? 'none';
  const keepsPending = (alert: Alert): boolean => {
    if (alert.kind === 'yearStory') return storyState !== 'none' && (alert.at <= now.getTime() || storyState === 'unknown');
    return alert.at <= now.getTime() || alert.kind === 'goal';
  };
  const planned: Alert[] = input.pending.filter((alert) => keepsPending(alert) && kindEnabled(prefs, alert.kind));
  if (wind !== null) planned.push(wind);
  if (prefs.syncProblems) {
    for (const alert of input.pending) {
      if (alert.kind === 'syncFailed' && alert.at > now.getTime()) planned.push(alert);
    }
    planned.push(...(input.fresh ?? []).filter((alert) => alert.kind === 'syncFailed'));
    const risk = planDataAtRisk(input);
    if (risk !== null) planned.push(risk);
  }
  const battery = planLowBattery(input);
  if (battery !== null) planned.push(battery);
  if (prefs.appUpdates !== false) {
    for (const alert of input.pending) {
      if (alert.kind === 'update' && alert.at > now.getTime()) planned.push(alert);
    }
    planned.push(...(input.fresh ?? []).filter((alert) => alert.kind === 'update' && !input.sent.includes(alert.id)));
  }
  if (prefs.morningDigest) planned.push(...planDigests(input));
  const copyReminder = planCopyReminder(input);
  if (copyReminder !== null) planned.push(copyReminder);
  if (prefs.goals) planned.push(...planGoals(input));
  if (prefs.goals) planned.push(...planStepsGoal(input));
  if (prefs.coachCheckins === true) {
    const checkin = planCoachCheckin(input);
    if (checkin !== null) planned.push(checkin);
  }
  const story = planYearStory(input);
  if (story !== null) planned.push(story);
  const seen = new Set<string>();
  return planned
    .filter((alert) => {
      if (seen.has(alert.id)) return false;
      seen.add(alert.id);
      return true;
    })
    .sort((a, b) => a.at - b.at);
}

export function trimInbox(entries: readonly InboxEntry[], now: Date): InboxEntry[] {
  const oldest = now.getTime() - 30 * DAY_MS;
  const seen = new Set<string>();
  return [...entries]
    .filter((entry) => entry.at >= oldest)
    .sort((a, b) => b.at - a.at)
    .filter((entry) => {
      if (seen.has(entry.id)) return false;
      seen.add(entry.id);
      return true;
    })
    .slice(0, INBOX_LIMIT);
}

export interface NotificationLedger {
  pending: Alert[];
  inbox: InboxEntry[];
  sent: string[];
}

const YEAR_STORY_ID = /^year-story:/;

/** Keeps the last SENT_LIMIT ids, and every year story id, so a notice sent once is never sent again. */
export function trimSent(ids: readonly string[]): string[] {
  const others = ids.filter((id) => !YEAR_STORY_ID.test(id)).length;
  let seen = 0;
  return ids.filter((id) => {
    if (YEAR_STORY_ID.test(id)) return true;
    seen += 1;
    return seen > others - SENT_LIMIT;
  });
}

export function reconcile(ledger: NotificationLedger, now: Date, delivered: boolean, stillScheduled: ReadonlySet<string>): NotificationLedger {
  const isDone = (alert: Alert): boolean => alert.at <= now.getTime() && !stillScheduled.has(alert.id);
  const done = ledger.pending.filter(isDone);
  const pending = ledger.pending.filter((alert) => !isDone(alert));
  const arrived = delivered ? done.filter((alert) => !ledger.sent.includes(alert.id)) : [];
  const inbox = trimInbox([...arrived.map((alert) => ({ ...alert, read: false })), ...ledger.inbox], now);
  const sent = trimSent([...ledger.sent, ...arrived.map((alert) => alert.id)]);
  return { pending, inbox, sent };
}

export function unreadCount(inbox: readonly InboxEntry[]): number {
  return inbox.filter((entry) => !entry.read).length;
}
