import { isRecord, parseJson, type Json } from '@/lib/json';

import { RUN_RESULTS, parseSkipReason, type BackgroundOutcome, type RunResult, type SkipReason } from './policy';

export const SYNC_LOG_KEY = 'sync.log';
export const SYNC_TRIGGERS = ['manual', 'opened', 'background', 'smart-wake', 'refresh'] as const;
export type SyncTrigger = (typeof SYNC_TRIGGERS)[number];
/** What woke the app for a sync nobody asked for: Android's job or the iPhone's band connection, or the iPhone safety net. */
export type BackgroundTrigger = 'background' | 'refresh';

const KEEP_S = 48 * 3600;
const MAX_ENTRIES = 120;
const DAY_S = 24 * 3600;

/** One try to sync, or a run that did not try and why. */
export interface SyncAttempt {
  at: number;
  trigger: SyncTrigger;
  result: RunResult | 'skipped';
  reason: SkipReason | null;
  /** Readings that came in. */
  samples: number;
}

/** Reasons that are not worth a line: nothing was wrong. */
const QUIET_REASONS: ReadonlySet<SkipReason> = new Set<SkipReason>(['off', 'recent']);

export function attemptOf(outcome: BackgroundOutcome, at: number, samples: number, trigger: BackgroundTrigger = 'background'): SyncAttempt | null {
  if (outcome.kind === 'skipped') return QUIET_REASONS.has(outcome.reason) ? null : { at, trigger, result: 'skipped', reason: outcome.reason, samples: 0 };
  return { at, trigger, result: outcome.result, reason: null, samples };
}

export function appendAttempt(log: readonly SyncAttempt[], attempt: SyncAttempt, nowS: number): SyncAttempt[] {
  return [...log, attempt].filter((entry) => entry.at > nowS - KEEP_S && entry.at <= nowS + 60).slice(-MAX_ENTRIES);
}

function wholeNumber(value: Json | undefined): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function parseAttempt(value: Json | undefined): SyncAttempt | null {
  if (!isRecord(value)) return null;
  const at = wholeNumber(value.at);
  const trigger = SYNC_TRIGGERS.find((known) => known === value.trigger);
  const result = value.result === 'skipped' ? 'skipped' : RUN_RESULTS.find((known) => known === value.result);
  const reason = value.reason === null || value.reason === undefined ? null : parseSkipReason(value.reason);
  if (at === null || trigger === undefined || result === undefined || (result === 'skipped') !== (reason !== null)) return null;
  return { at, trigger, result, reason, samples: wholeNumber(value.samples) ?? 0 };
}

export function parseSyncLog(raw: string | null): SyncAttempt[] {
  const value = raw === null ? undefined : parseJson(raw);
  if (!Array.isArray(value)) return [];
  return value
    .map(parseAttempt)
    .filter((entry): entry is SyncAttempt => entry !== null)
    .slice(-MAX_ENTRIES);
}

export function serializeSyncLog(log: readonly SyncAttempt[]): string {
  return JSON.stringify(log);
}

export interface SyncDay {
  /** Tries that brought data in during the last 24 hours. */
  syncs: number;
  failed: number;
  /** The longest stretch without data in the last 24 hours, with the reasons given in it. */
  longestGap: { from: number; to: number; reasons: SkipReason[] } | null;
}

function brought(entry: SyncAttempt): boolean {
  return entry.result === 'done' || entry.result === 'cut-short';
}

/** What a 24-hour strip shows: how many syncs, how many failed, and the longest stretch without one. */
export function syncDay(log: readonly SyncAttempt[], nowS: number, minGapS = 3 * 3600): SyncDay {
  const day = log.filter((entry) => entry.at > nowS - DAY_S && entry.at <= nowS);
  const good = day.filter(brought).map((entry) => entry.at);
  const edges = [nowS - DAY_S, ...good, nowS];
  let longestGap: SyncDay['longestGap'] = null;
  for (let i = 1; i < edges.length; i++) {
    const from = edges[i - 1] ?? 0;
    const to = edges[i] ?? 0;
    if (to - from < minGapS || (longestGap !== null && to - from <= longestGap.to - longestGap.from)) continue;
    const reasons = [...new Set(day.filter((entry) => entry.at > from && entry.at < to && entry.reason !== null).map((entry) => entry.reason).filter((reason): reason is SkipReason => reason !== null))];
    longestGap = { from, to, reasons };
  }
  return { syncs: good.length, failed: day.filter((entry) => entry.result === 'out-of-reach' || entry.result === 'failed').length, longestGap };
}
