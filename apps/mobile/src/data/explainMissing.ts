import {
  PLAUSIBLE_HR_MAX_BPM,
  PLAUSIBLE_HR_MIN_BPM,
  PLAUSIBLE_SLEEP_MAX_S,
  PLAUSIBLE_SPAN_MAX_S,
  SET_ASIDE_HEART_RATE_REASON,
  SET_ASIDE_SLEEP_REASON,
} from '@openhoop/analytics';
import type { DayRecord, SetAsideItem } from '@openhoop/core';

import type { TranslationKey, TranslationParams } from '@/i18n';
import { STALE_AFTER_S } from '@/lib/widgetSnapshot';

import type { ProfileField } from './energyDerived';
import { buildingProgress, expectedDay, isBuildingTerm, remaining, type Progress } from './progress';
import { TERMS, type TermId } from './terms';

export type MissingKind = 'needs-nights' | 'day-running' | 'not-recorded' | 'thin-signal' | 'needs-profile' | 'signal-missing' | 'other';
export type BandState = 'read' | 'stale' | 'no-window';

export interface MissingInput {
  term: TermId;
  reason: string | null;
  days: readonly DayRecord[];
  index: number;
  nowS: number;
  lastSyncAt: number | null;
  profileGaps: readonly ProfileField[];
  setAside?: readonly SetAsideItem[];
}

export interface MissingExplanation {
  term: TermId;
  kind: MissingKind;
  reason: string | null;
  window: 'night' | 'day';
  current: boolean;
  band: { state: BandState; lastSyncAt: number | null; tzOffsetS: number; nowS: number };
  progress: Progress | null;
  expectedDay: string | null;
  wornMinutes: number | null;
  profileGaps: readonly ProfileField[];
  setAside: SetAsideItem[];
}

export interface SetAsideText {
  what: TranslationKey;
  short: TranslationKey;
  why: TranslationKey;
  params: TranslationParams;
}

const HOUR_S = 3_600;

const SET_ASIDE_KIND: Readonly<Record<string, SetAsideItem['kind']>> = {
  [SET_ASIDE_SLEEP_REASON]: 'sleep',
  [SET_ASIDE_HEART_RATE_REASON]: 'heart-rate',
};

function setAsideFor(items: readonly SetAsideItem[], day: DayRecord | undefined, reason: string | null): SetAsideItem[] {
  const kind = reason === null ? undefined : SET_ASIDE_KIND[reason];
  if (kind === undefined || day === undefined) return [];
  return items.filter((item) => item.kind === kind && item.day === day.day);
}

export function setAsideText(item: SetAsideItem): SetAsideText {
  if (item.kind === 'heart-rate') {
    return {
      what: `setAside.field.${item.field}`,
      short: 'setAside.short.heart-rate',
      why: item.value < PLAUSIBLE_HR_MIN_BPM ? 'setAside.why.heart-rate-low' : 'setAside.why.heart-rate-high',
      params: { value: Math.round(item.value), min: PLAUSIBLE_HR_MIN_BPM, max: PLAUSIBLE_HR_MAX_BPM },
    };
  }
  const sleep = item.kind === 'sleep';
  const problem = item.reason === 'end-not-after-start' ? 'ends-first' : sleep ? 'long-sleep' : 'long-span';
  return {
    what: `setAside.kind.${item.kind}`,
    short: `setAside.short.${problem}`,
    why: `setAside.why.${problem}`,
    params: { hours: (sleep ? PLAUSIBLE_SLEEP_MAX_S : PLAUSIBLE_SPAN_MAX_S) / HOUR_S },
  };
}

function hasSamples(day: DayRecord, window: 'night' | 'day'): boolean {
  return window === 'night' ? [...day.sleep.periods, ...(day.sleep.asidePeriods ?? [])].some((p) => !p.nap) : day.heartRate.avg !== null;
}

function bandState(day: DayRecord | undefined, window: 'night' | 'day', nowS: number, lastSyncAt: number | null): BandState {
  if (day === undefined) return 'no-window';
  if (lastSyncAt === null || nowS - lastSyncAt >= STALE_AFTER_S) return 'stale';
  return hasSamples(day, window) ? 'read' : 'no-window';
}

function classify(input: MissingInput, progress: Progress | null): MissingKind {
  const { term, reason } = input;
  const window = TERMS[term].window;
  if (reason !== null && reason in SET_ASIDE_KIND) return 'other';
  if (reason === 'no-data' || reason === 'no-sleep') return 'not-recorded';
  if (reason === 'low-coverage' && window === 'night') return 'thin-signal';
  if (progress !== null) return 'needs-nights';
  if (reason === 'needs-history') return 'needs-nights';
  if (reason === 'low-coverage' && term === 'load') return 'day-running';
  if (reason === 'no-profile') return 'needs-profile';
  if (reason === 'missing-signal') return 'signal-missing';
  return 'other';
}

export function withSetAsideReason(term: TermId, reason: string | null, day: DayRecord | undefined): string | null {
  const unrecorded = reason === 'no-sleep' || reason === 'no-data';
  const nightAside = day?.sleep.asidePeriods?.some((p) => !p.nap) === true;
  return unrecorded && nightAside && TERMS[term].window === 'night' ? SET_ASIDE_SLEEP_REASON : reason;
}

export function explainMissing(given: MissingInput): MissingExplanation {
  const input = { ...given, reason: withSetAsideReason(given.term, given.reason, given.days[given.index]) };
  const { term, reason, days, index, nowS, lastSyncAt, profileGaps, setAside = [] } = input;
  const day = days[index];
  const window = TERMS[term].window;
  const progress = isBuildingTerm(term) ? buildingProgress(term, days, index) : null;
  const kind = classify(input, progress);
  const current = index === days.length - 1;
  const tzOffsetS = day?.tzOffsetS ?? 0;
  const needsNightsProgress = kind === 'needs-nights' ? progress : null;
  return {
    term,
    kind,
    reason,
    window,
    current,
    band: { state: bandState(day, window, nowS, lastSyncAt), lastSyncAt, tzOffsetS, nowS },
    progress: needsNightsProgress,
    expectedDay:
      needsNightsProgress !== null && current && day !== undefined ? expectedDay(day.day, day.end, nowS, tzOffsetS, remaining(needsNightsProgress)) : null,
    wornMinutes: kind === 'day-running' ? (day?.loadValidMinutes ?? null) : null,
    profileGaps,
    setAside: setAsideFor(setAside, day, reason),
  };
}
