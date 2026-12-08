import { sleepProblem } from '@openhoop/analytics';
import type { DayRecord, SleepEditRow, SleepPeriodRecord, SleepRole, SleepSource, SleepSpan } from '@openhoop/core';
import { MAIN_NIGHT_LATEST_TOD_S, MAIN_NIGHT_SCAN_AFTER_S } from '@openhoop/core/thresholds';

import { ownerSinceToUnix, unixToIsoDate } from '@/lib/dates';
import { formatClock } from '@/lib/format';

const DAY_S = 86_400;
const MINUTE_S = 60;
const CLOCK = /^([01]?\d|2[0-3])[:.]([0-5]\d)$/;

export interface SleepEditRequest {
  id: number | null;
  targetOnset: number | null;
  targetOffset: number | null;
  onset: number;
  offset: number;
  replaces: SleepSpan | null;
}

export interface EditableSleep {
  key: string;
  kind: 'night' | 'nap';
  onset: number;
  offset: number;
  asleepS: number;
  source: SleepSource;
  editId: number | null;
  targetOnset: number | null;
  targetOffset: number | null;
  removed: boolean;
  aside: boolean;
  role: SleepRole | null;
}

export function parseClock(text: string): number | null {
  const match = CLOCK.exec(text.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function nearestClockTime(minutes: number, referenceS: number, tzOffsetS: number): number {
  const local = referenceS + tzOffsetS;
  const midnight = Math.floor(local / DAY_S) * DAY_S;
  let best = midnight + minutes * MINUTE_S;
  for (const candidate of [best - DAY_S, best + DAY_S]) {
    if (Math.abs(candidate - local) < Math.abs(best - local)) best = candidate;
  }
  return best - tzOffsetS;
}

export function clockTimeOnDay(day: string, minutes: number, tzOffsetS: number): number | null {
  const midnight = ownerSinceToUnix(day, tzOffsetS);
  return midnight === null ? null : midnight + minutes * MINUTE_S;
}

function isAside(period: SleepPeriodRecord): boolean {
  return sleepProblem(period.onset, period.offset) !== null;
}

function exclusiveEnd(period: SleepPeriodRecord): number {
  return period.source === 'detected' ? period.offset + 1 : period.offset;
}

function roleOf(period: SleepPeriodRecord | undefined, edits: readonly SleepEditRow[]): SleepRole | null {
  const edit = period === undefined || period.editId === null ? undefined : edits.find((e) => e.id === period.editId);
  return edit?.role ?? null;
}

function targetOf(period: SleepPeriodRecord, edits: readonly SleepEditRow[]): { targetOnset: number | null; targetOffset: number | null } {
  const edit = period.editId === null ? undefined : edits.find((e) => e.id === period.editId);
  if (edit !== undefined) return { targetOnset: edit.targetOnset, targetOffset: edit.targetOffset };
  if (period.source === 'manual') return { targetOnset: null, targetOffset: null };
  return { targetOnset: period.onset, targetOffset: period.offset };
}

export function editableSleeps(day: DayRecord, edits: readonly SleepEditRow[]): EditableSleep[] {
  const out: EditableSleep[] = [];
  const periods = [...day.sleep.periods, ...(day.sleep.asidePeriods ?? [])];
  const night = periods.filter((p) => !p.nap).sort((a, b) => a.onset - b.onset);
  const first = night[0];
  const last = night[night.length - 1];
  if (first !== undefined && last !== undefined) {
    const edited = night.find((p) => p.editId !== null);
    const target = edited === undefined ? { targetOnset: first.onset, targetOffset: last.offset } : targetOf(edited, edits);
    out.push({
      key: `night-${first.onset}`,
      kind: 'night',
      onset: first.onset,
      offset: exclusiveEnd(last),
      asleepS: night.reduce((sum, p) => sum + p.asleepS, 0),
      source: edited?.source ?? 'detected',
      editId: edited?.editId ?? null,
      ...target,
      removed: false,
      aside: night.some(isAside),
      role: roleOf(edited, edits),
    });
  }
  for (const edit of edits) {
    if (!edit.removed || edit.targetOnset === null || edit.targetOffset === null || unixToIsoDate(edit.targetOffset, day.tzOffsetS) !== day.day) continue;
    out.push({
      key: `removed-${edit.id}`,
      kind: 'night',
      onset: edit.onset,
      offset: edit.offset,
      asleepS: 0,
      source: 'detected',
      editId: edit.id,
      targetOnset: edit.targetOnset,
      targetOffset: edit.targetOffset,
      removed: true,
      aside: false,
      role: null,
    });
  }
  for (const nap of periods.filter((p) => p.nap)) {
    out.push({
      key: `nap-${nap.onset}`,
      kind: 'nap',
      onset: nap.onset,
      offset: exclusiveEnd(nap),
      asleepS: nap.asleepS,
      source: nap.source,
      editId: nap.editId,
      ...targetOf(nap, edits),
      removed: false,
      aside: isAside(nap),
      role: roleOf(nap, edits),
    });
  }
  return out.sort((a, b) => a.onset - b.onset);
}

export type DraftResult = { ok: true; onset: number; offset: number } | { ok: false; problem: 'invalid-time' };

export function draftTimes(item: EditableSleep | null, day: string, tzOffsetS: number, startText: string, endText: string): DraftResult {
  const start = parseClock(startText);
  const end = parseClock(endText);
  if (start === null || end === null) return { ok: false, problem: 'invalid-time' };
  if (item === null) {
    const onset = clockTimeOnDay(day, start, tzOffsetS);
    const offset = clockTimeOnDay(day, end, tzOffsetS);
    return onset === null || offset === null ? { ok: false, problem: 'invalid-time' } : { ok: true, onset, offset };
  }
  const keep = (text: string, original: number, minutes: number): number =>
    text.trim() === formatClock(original, tzOffsetS) ? original : nearestClockTime(minutes, original, tzOffsetS);
  return { ok: true, onset: keep(startText, item.onset, start), offset: keep(endText, item.offset, end) };
}

function overlaps(a: SleepSpan, b: SleepSpan): boolean {
  return a.onset < b.offset && b.onset < a.offset;
}

export function otherSleepSpans(days: readonly DayRecord[], edits: readonly SleepEditRow[], request: Pick<SleepEditRequest, 'id' | 'replaces'>): SleepSpan[] {
  const replaced = (span: SleepSpan, manual: boolean): boolean => !manual && request.replaces !== null && overlaps(span, request.replaces);
  const out: SleepSpan[] = [];
  for (const day of days) {
    for (const p of day.sleep.periods) {
      const span = { onset: p.onset, offset: exclusiveEnd(p) };
      if ((request.id !== null && p.editId === request.id) || replaced(span, p.source === 'manual')) continue;
      out.push(span);
    }
  }
  for (const edit of edits) {
    if (edit.removed || edit.id === request.id || replaced(edit, edit.targetOnset === null)) continue;
    out.push({ onset: edit.onset, offset: edit.offset });
  }
  return out;
}

export function recomputeFrom(request: Pick<SleepEditRequest, 'onset' | 'targetOnset'>, previous: SleepEditRow | null): number {
  return Math.min(request.onset, request.targetOnset ?? request.onset, previous?.onset ?? request.onset, previous?.targetOnset ?? request.onset) - DAY_S;
}

export type SleepRoleAction = 'promote' | 'demote';

export function sleepRoleAction(item: EditableSleep, tzOffsetS: number): SleepRoleAction | null {
  if (item.removed || item.aside) return null;
  if (item.kind === 'night') return 'demote';
  const local = item.offset - 1 + tzOffsetS;
  const sinceMidnight = local - Math.floor(local / DAY_S) * DAY_S;
  return sinceMidnight < MAIN_NIGHT_SCAN_AFTER_S ? 'promote' : null;
}

export interface SleepRoleRequest {
  id: number | null;
  targetOnset: number | null;
  targetOffset: number | null;
  onset: number;
  offset: number;
  role: SleepRole;
}

export function sleepRoleRequest(item: EditableSleep, action: SleepRoleAction, edits: readonly SleepEditRow[]): SleepRoleRequest | null {
  const role: SleepRole = action === 'promote' ? 'main' : 'nap';
  const edit = item.editId === null ? undefined : edits.find((e) => e.id === item.editId && !e.removed);
  if (item.editId !== null && edit === undefined) return null;
  if (edit !== undefined) return { id: edit.id, targetOnset: edit.targetOnset, targetOffset: edit.targetOffset, onset: edit.onset, offset: edit.offset, role };
  return { id: null, targetOnset: item.targetOnset, targetOffset: item.targetOffset, onset: item.onset, offset: item.offset, role };
}

export type SleepRoleUndo = { kind: 'delete'; id: number } | { kind: 'restore'; edit: SleepEditRow };

export function sleepRoleUndo(request: SleepRoleRequest, savedId: number, previous: SleepEditRow | null): SleepRoleUndo {
  return request.id === null || previous === null ? { kind: 'delete', id: savedId } : { kind: 'restore', edit: previous };
}

const LINE_STEP_S = 6 * 3_600;

export interface SleepLineSegment {
  key: string;
  from: number;
  to: number;
  main: boolean;
}

export interface SleepLine {
  start: number;
  segments: SleepLineSegment[];
}

/** The 24 hours of the day overview start on the 6-hour mark at or before the earliest sleep shown. */
export function sleepLine(items: readonly EditableSleep[], tzOffsetS: number): SleepLine | null {
  const shown = items.filter((i) => !i.removed);
  const first = shown.reduce<number | null>((min, i) => (min === null || i.onset < min ? i.onset : min), null);
  if (first === null) return null;
  const local = first + tzOffsetS;
  const start = Math.floor(local / LINE_STEP_S) * LINE_STEP_S - tzOffsetS;
  const end = start + DAY_S;
  const segments = shown.flatMap((i) => {
    const from = Math.max(i.onset, start);
    const to = Math.min(i.offset, end);
    return to <= from ? [] : [{ key: i.key, from: (from - start) / DAY_S, to: (to - start) / DAY_S, main: i.kind === 'night' }];
  });
  return { start, segments };
}

/** The other sleep a role change moves: the night a promoted nap replaces, or the sleep likely to become the night after a demotion. */
export function roleSwapPartner(items: readonly EditableSleep[], item: EditableSleep, action: SleepRoleAction, tzOffsetS: number): EditableSleep | null {
  const others = items.filter((i) => i.key !== item.key && !i.removed && !i.aside);
  if (action === 'promote') return others.find((i) => i.kind === 'night') ?? null;
  const candidates = others.filter((i) => (i.source !== 'manual' || i.role === 'main') && i.role !== 'nap' && sleepRoleAction(i, tzOffsetS) !== null && timeOfDayS(i.offset - 1, tzOffsetS) < MAIN_NIGHT_LATEST_TOD_S);
  return candidates.reduce<EditableSleep | null>((best, i) => (best === null || i.asleepS > best.asleepS ? i : best), null);
}

function timeOfDayS(unixS: number, tzOffsetS: number): number {
  const local = unixS + tzOffsetS;
  return local - Math.floor(local / DAY_S) * DAY_S;
}
