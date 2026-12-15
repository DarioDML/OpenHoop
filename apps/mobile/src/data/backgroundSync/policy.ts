import { isRecord, parseJson, type Json } from '@/lib/json';

import type { DataSource } from '../types';

export const BACKGROUND_SYNC_KEY = 'backgroundSync.state';
/** Android decides when a run really starts; this is only what is asked for. */
export const BACKGROUND_INTERVAL_MIN = 120;
export const FOREGROUND_STALE_S = 15 * 60;
export const FOREGROUND_RETRY_S = 5 * 60;
export const BACKGROUND_RECENT_S = 30 * 60;
/** An iPhone run that iOS cut off goes on this much later, so a large backlog arrives in steps. */
export const CUT_SHORT_RETRY_S = 15 * 60;
/** An iPhone is never asked to wake the app sooner than this after now, so a run that could not sync cannot loop. */
export const MIN_WAKE_GAP_S = 15 * 60;
/** Android ends a job after ten minutes; what comes after the transfer needs the rest. */
export const TRANSFER_LIMIT_MS = 5 * 60_000;
/** The whole run, what follows the sync included, ends before the 520 s Android gives the headless task. */
export const RUN_LIMIT_MS = 500_000;
const FREE_FAILURES = 2;
const MAX_BACKOFF_S = 12 * 3600;

export const SKIP_REASONS = [
  'off',
  'demo',
  'no-band',
  'pair-again',
  'no-start-date',
  'busy',
  'recent',
  'backing-off',
  'battery-saver',
  'no-permission',
  'bluetooth-off',
  'not-bonded',
  'storage',
] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

export const RUN_RESULTS = ['done', 'cut-short', 'out-of-reach', 'failed'] as const;
export type RunResult = (typeof RUN_RESULTS)[number];

export type ReachProblem = 'no-permission' | 'bluetooth-off' | 'not-bonded';

export type BackgroundOutcome = { kind: 'ran'; result: RunResult } | { kind: 'skipped'; reason: SkipReason };

export interface BackgroundSyncState {
  /** When a background run last brought data in. */
  lastSyncAt: number | null;
  lastTryAt: number | null;
  last: BackgroundOutcome | null;
  lastAt: number | null;
  failures: number;
}

export const NO_BACKGROUND_SYNC: BackgroundSyncState = { lastSyncAt: null, lastTryAt: null, last: null, lastAt: null, failures: 0 };

/** On unless the wearer turned it off; Android is only asked for runs when there is a paired real band. */
export function backgroundSyncOn(choice: boolean | null): boolean {
  return choice !== false;
}

export interface SyncFacts {
  source: DataSource;
  bleId: string | null;
  pairAgain: boolean;
  hasStartDate: boolean;
  lastSyncAt: number | null;
  /** A live session, ECG, raw stream, workout, smart wake or another sync has the band. */
  busy: boolean;
  nowS: number;
}

function bandProblem(facts: SyncFacts): SkipReason | null {
  if (facts.source !== 'band') return 'demo';
  if (facts.bleId === null) return 'no-band';
  if (facts.pairAgain) return 'pair-again';
  if (!facts.hasStartDate) return 'no-start-date';
  return facts.busy ? 'busy' : null;
}

/** A clock that was set back must not keep the app from syncing. */
function within(sinceS: number | null, nowS: number, limitS: number): boolean {
  return sinceS !== null && nowS >= sinceS && nowS - sinceS < limitS;
}

export function foregroundSyncDue(facts: SyncFacts, lastTryAt: number | null): boolean {
  if (bandProblem(facts) !== null) return false;
  return !within(facts.lastSyncAt, facts.nowS, FOREGROUND_STALE_S) && !within(lastTryAt, facts.nowS, FOREGROUND_RETRY_S);
}

/** After a few failures in a row the band is probably away, so each next try waits twice as long. */
export function nextTryAt(state: BackgroundSyncState): number | null {
  if (state.lastTryAt === null || state.failures <= FREE_FAILURES) return null;
  const wait = BACKGROUND_INTERVAL_MIN * 60 * 2 ** Math.min(state.failures - FREE_FAILURES, 8);
  return state.lastTryAt + Math.min(wait, MAX_BACKOFF_S);
}

export function backgroundSkip(enabled: boolean, facts: SyncFacts, state: BackgroundSyncState): SkipReason | null {
  if (!enabled) return 'off';
  const band = bandProblem(facts);
  if (band !== null) return band;
  if (!cutShort(state) && within(facts.lastSyncAt, facts.nowS, BACKGROUND_RECENT_S)) return 'recent';
  const next = nextTryAt(state);
  return next !== null && within(state.lastTryAt, facts.nowS, next - (state.lastTryAt ?? 0)) ? 'backing-off' : null;
}

function cutShort(state: BackgroundSyncState): boolean {
  return state.last?.kind === 'ran' && state.last.result === 'cut-short';
}

/** When an iPhone should next wake the app to sync. */
export function nextSyncAt(state: BackgroundSyncState, lastSyncAt: number | null, nowS: number): number {
  const base = cutShort(state) ? (state.lastTryAt ?? nowS) + CUT_SHORT_RETRY_S : (lastSyncAt ?? nowS) + BACKGROUND_INTERVAL_MIN * 60;
  return Math.max(base, nextTryAt(state) ?? base, nowS + MIN_WAKE_GAP_S);
}

/** Whether Android should be asked for runs at all. */
export function wantsBackgroundSync(enabled: boolean, source: DataSource, bleId: string | null, pairAgain: boolean): boolean {
  return enabled && source === 'band' && bleId !== null && !pairAgain;
}

export function afterOutcome(state: BackgroundSyncState, outcome: BackgroundOutcome, nowS: number): BackgroundSyncState {
  if (outcome.kind === 'skipped') return { ...state, last: outcome, lastAt: nowS };
  const brought = outcome.result === 'done' || outcome.result === 'cut-short';
  return {
    lastSyncAt: brought ? nowS : state.lastSyncAt,
    lastTryAt: nowS,
    last: outcome,
    lastAt: nowS,
    failures: brought ? 0 : state.failures + 1,
  };
}

/** When the newest data came in while nobody looked; null when the wearer was there, and so awake. */
export function unwatchedSyncAt(lastSyncAt: number | null, unwatched: boolean, state: BackgroundSyncState): number | null {
  if (lastSyncAt === null) return null;
  return unwatched || (state.lastSyncAt !== null && state.lastSyncAt >= lastSyncAt) ? lastSyncAt : null;
}

function wholeNumber(value: Json | undefined): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function parseSkipReason(value: Json | undefined): SkipReason | null {
  return SKIP_REASONS.find((reason) => reason === value) ?? null;
}

function parseOutcome(value: Json | undefined): BackgroundOutcome | null {
  if (!isRecord(value)) return null;
  if (value.kind === 'skipped') {
    const reason = parseSkipReason(value.reason);
    return reason === null ? null : { kind: 'skipped', reason };
  }
  const result = RUN_RESULTS.find((known) => known === value.result);
  return value.kind === 'ran' && result !== undefined ? { kind: 'ran', result } : null;
}

export function parseBackgroundSync(raw: string | null): BackgroundSyncState {
  const value = raw === null ? undefined : parseJson(raw);
  if (!isRecord(value)) return NO_BACKGROUND_SYNC;
  return {
    lastSyncAt: wholeNumber(value.lastSyncAt),
    lastTryAt: wholeNumber(value.lastTryAt),
    last: parseOutcome(value.last),
    lastAt: wholeNumber(value.lastAt),
    failures: Math.min(wholeNumber(value.failures) ?? 0, 1_000),
  };
}

export function serializeBackgroundSync(state: BackgroundSyncState): string {
  return JSON.stringify(state);
}
