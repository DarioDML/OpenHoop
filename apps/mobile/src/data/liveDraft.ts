import type { Interval } from '@openhoop/analytics';

import { ACTIVITY_TYPES, type ActivityType } from './activityDerived';
import { IDLE_SESSION, type LiveSession } from './liveSession';

/** A workout left running longer than this was forgotten, not recorded. */
export const MAX_DRAFT_AGE_S = 24 * 60 * 60;

export interface LiveDraft {
  type: ActivityType;
  gps: boolean;
  startedAt: number;
  pausedAt: number | null;
  paused: Interval[];
}

export function draftFromSession(session: LiveSession, type: ActivityType, gps: boolean): LiveDraft | null {
  if ((session.phase !== 'running' && session.phase !== 'paused') || session.startedAt === null) return null;
  return { type, gps, startedAt: session.startedAt, pausedAt: session.phase === 'paused' ? session.pausedAt : null, paused: [...session.paused] };
}

export function sessionFromDraft(draft: LiveDraft): LiveSession {
  return {
    ...IDLE_SESSION,
    phase: draft.pausedAt === null ? 'running' : 'paused',
    startedAt: draft.startedAt,
    pausedAt: draft.pausedAt,
    paused: [...draft.paused],
  };
}

export function serializeLiveDraft(draft: LiveDraft): string {
  return JSON.stringify({ v: 1, ...draft });
}

function isWholeSecond(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function intervalsFrom(value: unknown, startedAt: number, until: number): Interval[] | null {
  if (!Array.isArray(value)) return null;
  const out: Interval[] = [];
  let floor = startedAt;
  for (const item of value) {
    if (typeof item !== 'object' || item === null) return null;
    const { start, end } = item as { start?: unknown; end?: unknown };
    if (!isWholeSecond(start) || !isWholeSecond(end) || start < floor || end <= start || end > until) return null;
    out.push({ start, end });
    floor = end;
  }
  return out;
}

/** Reads a stored draft back; anything malformed, from the future or older than the cap reads as no draft. */
export function parseLiveDraft(raw: string | null | undefined, nowS: number): LiveDraft | null {
  if (typeof raw !== 'string' || raw.length === 0) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  const { v, type, gps, startedAt, pausedAt, paused } = data as Record<string, unknown>;
  if (v !== 1) return null;
  const kind = ACTIVITY_TYPES.find((t) => t === type);
  if (kind === undefined || typeof gps !== 'boolean' || !isWholeSecond(startedAt)) return null;
  const now = Math.floor(nowS);
  if (startedAt > now || now - startedAt > MAX_DRAFT_AGE_S) return null;
  if (pausedAt !== null && (!isWholeSecond(pausedAt) || pausedAt < startedAt || pausedAt > now)) return null;
  const intervals = intervalsFrom(paused, startedAt, pausedAt ?? now);
  if (intervals === null) return null;
  const lastEnd = intervals[intervals.length - 1]?.end ?? startedAt;
  if (pausedAt !== null && pausedAt < lastEnd) return null;
  return { type: kind, gps, startedAt, pausedAt, paused: intervals };
}
