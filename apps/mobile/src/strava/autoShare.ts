import type { ActivityRow, DayRecord } from '@openhoop/core';

import { dayEntries, type ActivityEntry } from '@/data/activities';
import { ACTIVITY_TYPES, type ActivityType } from '@/data/activityDerived';
import { isRecord, type Json } from '@/lib/json';

import type { Ledger } from './ledger';
import { stravaKey } from './tcx';

export const AUTO_SHARE_MODES = ['all', 'byType', 'manual'] as const;
export type AutoShareMode = (typeof AUTO_SHARE_MODES)[number];

export const DEFAULT_AUTO_SHARE_TYPES: readonly ActivityType[] = ['running', 'cycling'];
export const AUTO_SHARE_SETTLE_S = 15 * 60;
export const AUTO_SHARE_LOOKBACK_DAYS = 3;

export interface AutoSharePrefs {
  mode: AutoShareMode;
  types: ActivityType[];
  since: number | null;
}

export function defaultAutoSharePrefs(): AutoSharePrefs {
  return { mode: 'manual', types: [...DEFAULT_AUTO_SHARE_TYPES], since: null };
}

function isAutoShareMode(value: Json | undefined): value is AutoShareMode {
  return AUTO_SHARE_MODES.some((mode) => mode === value);
}

export function parseAutoSharePrefs(value: Json | undefined): AutoSharePrefs {
  const base = defaultAutoSharePrefs();
  if (!isRecord(value)) return base;
  const mode = isAutoShareMode(value.mode) ? value.mode : base.mode;
  const listed = value.types;
  const types = Array.isArray(listed) ? ACTIVITY_TYPES.filter((type) => listed.includes(type)) : base.types;
  const since = typeof value.since === 'number' && Number.isSafeInteger(value.since) && value.since > 0 ? value.since : null;
  return { mode, types, since: mode === 'manual' ? null : since };
}

export function withMode(prefs: AutoSharePrefs, mode: AutoShareMode, nowS: number): AutoSharePrefs {
  if (mode === 'manual') return { ...prefs, mode, since: null };
  return { ...prefs, mode, since: prefs.mode === 'manual' || prefs.since === null ? nowS : prefs.since };
}

export function toggleType(prefs: AutoSharePrefs, type: ActivityType): AutoSharePrefs {
  const types = prefs.types.includes(type) ? prefs.types.filter((item) => item !== type) : ACTIVITY_TYPES.filter((item) => item === type || prefs.types.includes(item));
  return { ...prefs, types };
}

export function sharesType(prefs: AutoSharePrefs, type: ActivityType | null): boolean {
  if (prefs.mode === 'all') return true;
  if (prefs.mode === 'byType') return type !== null && prefs.types.includes(type);
  return false;
}

export interface CandidateInput {
  days: readonly DayRecord[];
  activities: readonly ActivityRow[];
  prefs: AutoSharePrefs;
  ledger: Ledger;
  failed: ReadonlySet<string>;
  nowS: number;
}

export interface AutoShareCandidate {
  entry: ActivityEntry;
  tzOffsetS: number;
}

const DETECTED_KEY = /^detected:(\d+)$/;

// A workout detected again can start at another second. One that was shared under its earlier start is not sent twice.
function sharedUnderEarlierStart(entry: ActivityEntry, ledger: Ledger): boolean {
  if (entry.kind !== 'detected' && entry.kind !== 'edited') return false;
  return Object.keys(ledger).some((key) => {
    const match = DETECTED_KEY.exec(key);
    if (match === null) return false;
    const at = Number(match[1]);
    return at >= entry.start && at <= entry.end;
  });
}

export function autoShareCandidates({ days, activities, prefs, ledger, failed, nowS }: CandidateInput): AutoShareCandidate[] {
  const since = prefs.since;
  if (prefs.mode === 'manual' || since === null) return [];
  const out: AutoShareCandidate[] = [];
  for (const day of days.slice(-AUTO_SHARE_LOOKBACK_DAYS)) {
    for (const entry of dayEntries(days, day, activities)) {
      if (entry.kind === 'live' || entry.start < since || entry.end > nowS - AUTO_SHARE_SETTLE_S) continue;
      if (!sharesType(prefs, entry.type)) continue;
      const key = stravaKey(entry);
      if (ledger[key] !== undefined || failed.has(key) || sharedUnderEarlierStart(entry, ledger)) continue;
      out.push({ entry, tzOffsetS: day.tzOffsetS });
    }
  }
  return out.sort((a, b) => a.entry.start - b.entry.start);
}
