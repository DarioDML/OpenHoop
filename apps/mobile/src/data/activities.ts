import { ACTIVITY_MAX_S, ACTIVITY_MIN_S, ACTIVITY_NOTE_MAX, sameSession, spanProblem, totalSeconds, type ActiveMinutes } from '@openhoop/analytics';
import type { ActivityInput, ActivityRow, DayRecord, RoutePoint, StrengthSession, WorkoutRecord } from '@openhoop/core';
import { mergeGaps } from '@openhoop/core/activity-merge';
import { isOneOf } from '@openhoop/protocol/guards';

import { parseIsoDate, unixToIsoDate } from '@/lib/dates';

import { ACTIVITY_TYPES, type ActivityType } from './activityDerived';
import { matchOverrides } from './overrides';
import { sessionTotals } from './strength';

export type EntryKind = 'detected' | 'edited' | 'manual' | 'live';

export interface EntryMetrics {
  activeS: number;
  load: number | null;
  loadReason: string | null;
  zoneSeconds: number[];
  avgHr: number | null;
  maxHr: number | null;
  activeMinutes: ActiveMinutes | null;
}

export interface ActivityEntry {
  key: string;
  kind: EntryKind;
  id: number | null;
  detectedStart: number | null;
  type: ActivityType | null;
  label: string | null;
  start: number;
  end: number;
  note: string | null;
  metrics: EntryMetrics;
  hasLoad: boolean;
  possible: boolean;
}

export function isActivityType(value: string): value is ActivityType {
  return isOneOf(ACTIVITY_TYPES, value);
}

export function toActivityType(value: string): ActivityType {
  return isActivityType(value) ? value : 'other';
}

function fromRow(row: ActivityRow, kind: EntryKind): ActivityEntry {
  return {
    key: `a:${row.id}`,
    kind,
    id: row.id,
    detectedStart: row.detectedStart,
    type: toActivityType(row.type),
    label: null,
    start: row.start,
    end: row.end,
    note: row.note,
    metrics: {
      activeS: row.metrics.activeS,
      load: row.metrics.load,
      loadReason: row.metrics.loadReason,
      zoneSeconds: row.metrics.zoneSeconds,
      avgHr: row.metrics.avgHr,
      maxHr: row.metrics.maxHr,
      activeMinutes: row.metrics.activeMinutes,
    },
    hasLoad: true,
    possible: false,
  };
}

function fromWorkout(workout: WorkoutRecord): ActivityEntry {
  return {
    key: `w:${workout.start}`,
    kind: 'detected',
    id: null,
    detectedStart: workout.start,
    type: workout.kind ?? null,
    label: workout.label,
    start: workout.start,
    end: workout.end,
    note: null,
    metrics: {
      activeS: workout.end - workout.start,
      load: null,
      loadReason: null,
      zoneSeconds: workout.zoneSeconds,
      avgHr: workout.avgHr,
      maxHr: workout.maxHr,
      activeMinutes: null,
    },
    hasLoad: false,
    possible: workout.possible === true,
  };
}

function isOwn(row: ActivityRow): boolean {
  return row.source === 'manual' || row.source === 'live';
}

export function dayOfActivity(days: readonly DayRecord[], t: number): DayRecord | null {
  for (let i = 0; i < days.length; i++) {
    const day = days[i];
    if (day === undefined) continue;
    const next = days[i + 1];
    const end = next === undefined ? day.end : next.start;
    if (t >= day.start && t < end) return day;
  }
  for (let i = days.length - 1; i >= 0; i--) {
    const day = days[i];
    if (day !== undefined && unixToIsoDate(t, day.tzOffsetS) === day.day) return day;
  }
  return null;
}

export function dayEntries(days: readonly DayRecord[], day: DayRecord, rows: readonly ActivityRow[]): ActivityEntry[] {
  const own = rows.filter((r) => isOwn(r) && r.deletedAt === null && dayOfActivity(days, r.start)?.day === day.day);
  const ownWindows = own.map((r) => ({ start: r.start, end: r.end }));
  const out: ActivityEntry[] = own.map((r) => fromRow(r, r.source === 'live' ? 'live' : 'manual'));
  const overrides = matchOverrides(day.workouts, rows);
  for (const workout of day.workouts) {
    const override = overrides.get(workout);
    if (override !== undefined) {
      if (override.deletedAt === null) out.push(fromRow(override, 'edited'));
      continue;
    }
    if (sameSession({ start: workout.start, end: workout.end }, ownWindows)) continue;
    out.push(fromWorkout(workout));
  }
  const used = new Set([...overrides.values()].map((row) => row.id));
  for (const workout of day.asideWorkouts ?? []) {
    const fixed = asideOverride(rows, workout);
    if (fixed !== undefined && fixed.deletedAt === null && !used.has(fixed.id)) out.push(fromRow(fixed, 'edited'));
  }
  return out.sort((a, b) => a.start - b.start);
}

export interface DayTotals {
  count: number;
  seconds: number;
}

export interface StrengthItem {
  key: string;
  sessionId: number;
  name: string;
  start: number;
  end: number;
  sets: number;
  volumeKg: number;
}

export type DayItem = { kind: 'activity'; key: string; start: number; entry: ActivityEntry; sameAs: string | null } | { kind: 'strength'; key: string; start: number; session: StrengthItem };

export function dayStrength(sessions: readonly StrengthSession[], day: string): StrengthItem[] {
  const out: StrengthItem[] = [];
  for (const session of sessions) {
    if (session.day !== day || session.endedAt === null) continue;
    const totals = sessionTotals(session.sets);
    out.push({ key: `s:${session.id}`, sessionId: session.id, name: session.name, start: session.startedAt, end: session.endedAt, sets: totals.sets, volumeKg: totals.volumeKg });
  }
  return out.sort((a, b) => a.start - b.start);
}

export const SAME_SESSION_SHARE = 0.5;
export const SAME_SESSION_MIN_OVERLAP_S = 300;

export function sameStrengthSession(entry: ActivityEntry, strength: readonly StrengthItem[]): StrengthItem | null {
  if (entry.id !== null || entry.kind !== 'detected') return null;
  const length = entry.end - entry.start;
  if (length <= 0) return null;
  for (const session of strength) {
    const shorter = Math.min(length, session.end - session.start);
    if (shorter <= 0) continue;
    const overlap = Math.min(entry.end, session.end) - Math.max(entry.start, session.start);
    if (overlap >= SAME_SESSION_MIN_OVERLAP_S && overlap / shorter >= SAME_SESSION_SHARE) return session;
  }
  return null;
}

export function dayItems(entries: readonly ActivityEntry[], strength: readonly StrengthItem[]): DayItem[] {
  const items: DayItem[] = [
    ...entries.map((entry): DayItem => ({ kind: 'activity', key: entry.key, start: entry.start, entry, sameAs: sameStrengthSession(entry, strength)?.name ?? null })),
    ...strength.map((session): DayItem => ({ kind: 'strength', key: session.key, start: session.start, session })),
  ];
  return items.sort((a, b) => a.start - b.start);
}

export function dayTotals(entries: readonly ActivityEntry[], strength: readonly StrengthItem[] = []): DayTotals {
  const windows = [...entries, ...strength].map((e) => ({ start: e.start, end: e.end }));
  const separate = entries.filter((entry) => sameStrengthSession(entry, strength) === null).length;
  return { count: separate + strength.length, seconds: totalSeconds(windows) };
}

export function entryById(rows: readonly ActivityRow[], id: number): ActivityEntry | null {
  const row = rows.find((r) => r.id === id && r.deletedAt === null);
  if (row === undefined) return null;
  return fromRow(row, row.source === 'auto' ? 'edited' : row.source);
}

export function entryForWorkout(rows: readonly ActivityRow[], workout: WorkoutRecord, dayWorkouts: readonly WorkoutRecord[] = [workout]): ActivityEntry | null {
  const override = matchOverrides(dayWorkouts.includes(workout) ? dayWorkouts : [workout], rows).get(workout);
  if (override === undefined) return fromWorkout(workout);
  return override.deletedAt === null ? fromRow(override, 'edited') : null;
}

function asideOverride(rows: readonly ActivityRow[], workout: WorkoutRecord): ActivityRow | undefined {
  return rows.find((row) => row.source === 'auto' && row.detectedStart === workout.start);
}

export function entryForAside(rows: readonly ActivityRow[], workout: WorkoutRecord): ActivityEntry | null {
  const override = asideOverride(rows, workout);
  if (override === undefined) return fromWorkout(workout);
  return override.deletedAt === null ? fromRow(override, 'edited') : null;
}

/** A set-aside entry keeps its record but shows none of the numbers worked out over its span. */
export function withoutAsideValues(entry: ActivityEntry): ActivityEntry {
  if (spanProblem(entry.start, entry.end) === null) return entry;
  return { ...entry, metrics: { ...entry.metrics, activeS: Math.max(0, entry.end - entry.start), load: null, loadReason: null, activeMinutes: null } };
}

export function detectedWorkoutFor(days: readonly DayRecord[], rows: readonly ActivityRow[], entry: Pick<ActivityEntry, 'id' | 'detectedStart' | 'start'>): WorkoutRecord | null {
  if (entry.id === null || entry.detectedStart === null) return null;
  const found = dayOfActivity(days, entry.detectedStart) ?? dayOfActivity(days, entry.start);
  const workouts = [...(found?.workouts ?? []), ...(found?.asideWorkouts ?? [])];
  const overrides = matchOverrides(workouts, rows);
  return workouts.find((w) => overrides.get(w)?.id === entry.id) ?? null;
}

export type MergeTarget = { kind: 'activity'; id: number } | { kind: 'detected'; workout: WorkoutRecord };

export interface MergeCandidate {
  key: string;
  entry: ActivityEntry;
  target: MergeTarget;
}

export function mergeTarget(entry: Pick<ActivityEntry, 'id' | 'detectedStart'>, workouts: readonly WorkoutRecord[]): MergeTarget | null {
  if (entry.id !== null) return { kind: 'activity', id: entry.id };
  const workout = workouts.find((w) => w.start === entry.detectedStart);
  return workout === undefined ? null : { kind: 'detected', workout };
}

export function mergeTargetStart(target: MergeTarget, rows: readonly ActivityRow[]): number | null {
  if (target.kind === 'detected') return target.workout.start;
  return rows.find((r) => r.id === target.id)?.start ?? null;
}

export function detectedMergeInput(deviceId: number, workout: WorkoutRecord): ActivityInput {
  return { deviceId, source: 'auto', detectedStart: workout.start, type: workout.kind ?? 'other', start: workout.start, end: workout.end, paused: [], note: null };
}

export function mergeCandidates(days: readonly DayRecord[], rows: readonly ActivityRow[], entry: Pick<ActivityEntry, 'key' | 'start' | 'end'>): MergeCandidate[] {
  const home = dayOfActivity(days, entry.start);
  if (home === null) return [];
  const index = days.indexOf(home);
  const out: MergeCandidate[] = [];
  for (const day of days.slice(Math.max(0, index - 1), index + 2)) {
    for (const other of dayEntries(days, day, rows)) {
      if (other.key === entry.key || spanProblem(other.start, other.end) !== null) continue;
      if (Math.max(entry.end, other.end) - Math.min(entry.start, other.start) > ACTIVITY_MAX_S) continue;
      const target = mergeTarget(other, day.workouts);
      if (target !== null) out.push({ key: other.key, entry: other, target });
    }
  }
  return out.sort((a, b) => a.entry.start - b.entry.start);
}

export function mergedSources(rows: readonly ActivityRow[], id: number | null): ActivityRow[] {
  return id === null ? [] : rows.filter((r) => r.mergedInto === id).sort((a, b) => a.start - b.start || a.id - b.id);
}

export interface MergePreview {
  start: number;
  end: number;
  gaps: { start: number; end: number }[];
  type: ActivityType | null;
}

/** What merging these entries gives: one span, the time between them as pauses and the longest one's type. */
export function mergePreview(entries: readonly Pick<ActivityEntry, 'start' | 'end' | 'type'>[]): MergePreview | null {
  if (entries.length < 2) return null;
  const longest = entries.reduce((best, e) => (e.end - e.start > best.end - best.start ? e : best));
  return {
    start: Math.min(...entries.map((e) => e.start)),
    end: Math.max(...entries.map((e) => e.end)),
    gaps: mergeGaps(entries),
    type: longest.type,
  };
}

export type MadeFromPart = { kind: 'part'; row: ActivityRow; index: number } | { kind: 'pause'; start: number; end: number };

/** The originals of a merged activity in time order, with the time between them as pauses. */
export function madeFromParts(sources: readonly ActivityRow[]): MadeFromPart[] {
  const gaps = mergeGaps(sources);
  const parts: MadeFromPart[] = [...sources.map((row, index) => ({ kind: 'part' as const, row, index })), ...gaps.map((g) => ({ kind: 'pause' as const, ...g }))];
  return parts.sort((a, b) => (a.kind === 'part' ? a.row.start : a.start) - (b.kind === 'part' ? b.row.start : b.start));
}

export function routeWithin(route: readonly RoutePoint[], startS: number, endS: number): RoutePoint[] {
  return route.filter((p) => p.tMs >= startS * 1000 && p.tMs <= endS * 1000);
}

export function parseIdParam(value: string | string[] | undefined): number | null {
  if (typeof value !== 'string' || !/^\d{1,12}$/.test(value)) return null;
  const id = Number(value);
  return id > 0 ? id : null;
}

export type FormError = 'type' | 'date' | 'start' | 'end' | 'endBeforeStart' | 'future' | 'tooShort' | 'tooLong' | 'note';

export interface ActivityForm {
  type: string;
  date: string;
  startTime: string;
  endTime: string;
  note: string;
}

export interface ValidActivity {
  type: ActivityType;
  start: number;
  end: number;
  note: string | null;
}

export type FormResult = { ok: true; value: ValidActivity } | { ok: false; error: FormError };

const TIME = /^([01]?\d|2[0-3]):([0-5]\d)$/;
export const OVERNIGHT_MAX_S = 12 * 3600;

export function parseClock(text: string): number | null {
  const match = TIME.exec(text.trim());
  if (!match) return null;
  return Number(match[1]) * 3600 + Number(match[2]) * 60;
}

export function localUnix(date: string, secondsOfDay: number, tzOffsetS: number): number | null {
  const parts = parseIsoDate(date.trim());
  if (parts === null) return null;
  return Math.floor(Date.UTC(parts.y, parts.m - 1, parts.d) / 1000) + secondsOfDay - tzOffsetS;
}

export function validateActivityForm(form: ActivityForm, nowS: number, tzOffsetS: number): FormResult {
  if (!isActivityType(form.type)) return { ok: false, error: 'type' };
  const startOfDay = parseClock(form.startTime);
  if (startOfDay === null) return { ok: false, error: 'start' };
  const endOfDay = parseClock(form.endTime);
  if (endOfDay === null) return { ok: false, error: 'end' };
  const start = localUnix(form.date, startOfDay, tzOffsetS);
  if (start === null) return { ok: false, error: 'date' };
  const sameDay = endOfDay - startOfDay;
  const span = sameDay > 0 ? sameDay : sameDay + 86_400;
  if (sameDay === 0 || (sameDay < 0 && span > OVERNIGHT_MAX_S)) return { ok: false, error: 'endBeforeStart' };
  const end = start + span;
  if (end > nowS) return { ok: false, error: 'future' };
  if (end - start < ACTIVITY_MIN_S) return { ok: false, error: 'tooShort' };
  if (end - start > ACTIVITY_MAX_S) return { ok: false, error: 'tooLong' };
  const note = form.note.trim();
  if (note.length > ACTIVITY_NOTE_MAX) return { ok: false, error: 'note' };
  return { ok: true, value: { type: form.type, start, end, note: note === '' ? null : note } };
}

function pad(n: number): string {
  return n.toString().padStart(2, '0');
}

export function clockText(unixS: number, tzOffsetS: number): string {
  const d = new Date((unixS + tzOffsetS) * 1000);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export function formFor(type: ActivityType, start: number, end: number, note: string | null, tzOffsetS: number): ActivityForm {
  return { type, date: unixToIsoDate(start, tzOffsetS), startTime: clockText(start, tzOffsetS), endTime: clockText(end, tzOffsetS), note: note ?? '' };
}

export function keepSeconds(original: { start: number; end: number }, edited: { start: number; end: number }): { start: number; end: number } {
  const sameMinute = (a: number, b: number): boolean => Math.floor(a / 60) * 60 === b;
  const start = sameMinute(original.start, edited.start) ? original.start : edited.start;
  const end = sameMinute(original.end, edited.end) ? original.end : edited.end;
  return end > start ? { start, end } : edited;
}

/** How long a deletion can be taken back. */
export const DELETE_UNDO_MS = 8_000;

export interface TimeRange {
  start: number;
  end: number;
}

export interface RangeWindow {
  from: number;
  to: number;
  ticks: number[];
}

const HALF_HOUR_S = 1_800;
const RANGE_PAD_S = 600;

function tickStepFor(spanS: number): number {
  if (spanS <= 3 * 3_600) return HALF_HOUR_S;
  if (spanS <= 6 * 3_600) return 3_600;
  if (spanS <= 12 * 3_600) return 2 * 3_600;
  return 4 * 3_600;
}

export function rangeWindow(range: TimeRange, tzOffsetS: number): RangeWindow {
  const step = tickStepFor(range.end - range.start + 2 * RANGE_PAD_S);
  const from = Math.floor((range.start - RANGE_PAD_S + tzOffsetS) / step) * step - tzOffsetS;
  const to = Math.ceil((range.end + RANGE_PAD_S + tzOffsetS) / step) * step - tzOffsetS;
  const ticks: number[] = [];
  for (let t = from; t <= to; t += step) ticks.push(t);
  return { from, to, ticks };
}

export function dragRange(range: TimeRange, handle: 'start' | 'end', to: number, bounds: { from: number; to: number }, minSpanS: number = ACTIVITY_MIN_S, stepS = 60): TimeRange {
  const snapped = Math.round(to / stepS) * stepS;
  if (handle === 'start') return { start: Math.min(Math.max(snapped, bounds.from), range.end - minSpanS), end: range.end };
  return { start: range.start, end: Math.max(Math.min(snapped, bounds.to), range.start + minSpanS) };
}

export function formRange(form: ActivityForm, tzOffsetS: number): TimeRange | null {
  const startOfDay = parseClock(form.startTime);
  const endOfDay = parseClock(form.endTime);
  if (startOfDay === null || endOfDay === null) return null;
  const start = localUnix(form.date, startOfDay, tzOffsetS);
  if (start === null) return null;
  const sameDay = endOfDay - startOfDay;
  const span = sameDay > 0 ? sameDay : sameDay + 86_400;
  if (sameDay === 0 || (sameDay < 0 && span > OVERNIGHT_MAX_S)) return null;
  return { start, end: start + span };
}

export function withRange(form: ActivityForm, range: TimeRange, tzOffsetS: number): ActivityForm {
  return { ...form, date: unixToIsoDate(range.start, tzOffsetS), startTime: clockText(range.start, tzOffsetS), endTime: clockText(range.end, tzOffsetS) };
}

export const CHART_POINTS = 150;
export const MIN_CHART_BUCKET_S = 5;

export function chartBucketS(durationS: number): number {
  return Math.max(MIN_CHART_BUCKET_S, Math.ceil(durationS / CHART_POINTS));
}

export const RECENT_TYPES_MAX = 5;

export function recentActivityTypes(rows: readonly ActivityRow[], limit: number = RECENT_TYPES_MAX): ActivityType[] {
  const out: ActivityType[] = [];
  const newestFirst = rows.filter((r) => r.deletedAt === null && isActivityType(r.type)).sort((a, b) => b.start - a.start);
  for (const row of newestFirst) {
    if (out.length >= limit) break;
    const type = toActivityType(row.type);
    if (!out.includes(type)) out.push(type);
  }
  return out;
}

export function matchesActivitySearch(label: string, query: string): boolean {
  const needle = query.trim().toLowerCase();
  return needle === '' || label.toLowerCase().includes(needle);
}

export function defaultForm(type: ActivityType, nowS: number, tzOffsetS: number): ActivityForm {
  const end = Math.floor(nowS / 300) * 300;
  return formFor(type, end - 3600, end, null, tzOffsetS);
}
