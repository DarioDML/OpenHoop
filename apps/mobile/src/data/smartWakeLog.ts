import { SLEEP_STAGES, STAGE_EPOCH_S, type SleepStage } from '@openhoop/analytics';
import type { StageEpochRow } from '@openhoop/core';

export const SMART_WAKE_LOG_KEY = 'smartWake.log';
export const SMART_WAKE_LOG_MAX = 60;

export type SmartRingReason = 'light' | 'goal' | 'awake';

export interface SmartRing {
  rangAt: number;
  epochT: number;
  reason: SmartRingReason;
  live: SleepStage;
  morning: SleepStage | null;
}

export interface SmartWakeAudit {
  rings: number;
  judged: number;
  inDeep: number;
}

const REASONS: readonly SmartRingReason[] = ['light', 'goal', 'awake'];

function isStage(value: unknown): value is SleepStage {
  return typeof value === 'string' && (SLEEP_STAGES as readonly string[]).includes(value);
}

function isReason(value: unknown): value is SmartRingReason {
  return typeof value === 'string' && (REASONS as readonly string[]).includes(value);
}

function isTime(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function toRing(value: unknown): SmartRing | null {
  if (typeof value !== 'object' || value === null) return null;
  const rangAt: unknown = Reflect.get(value, 'rangAt');
  const epochT: unknown = Reflect.get(value, 'epochT');
  const reason: unknown = Reflect.get(value, 'reason');
  const live: unknown = Reflect.get(value, 'live');
  const morning: unknown = Reflect.get(value, 'morning');
  if (!isTime(rangAt) || !isTime(epochT) || !isReason(reason) || !isStage(live)) return null;
  if (morning !== null && !isStage(morning)) return null;
  return { rangAt, epochT, reason, live, morning };
}

export function parseSmartWakeLog(text: string | null): SmartRing[] {
  if (text === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((entry: unknown) => {
    const ring = toRing(entry);
    return ring === null ? [] : [ring];
  });
}

export function serializeSmartWakeLog(rings: readonly SmartRing[]): string {
  return JSON.stringify(rings);
}

export function appendRing(log: readonly SmartRing[], ring: SmartRing): SmartRing[] {
  return [...log, ring].slice(-SMART_WAKE_LOG_MAX);
}

function covering(epochs: readonly StageEpochRow[], t: number): StageEpochRow | undefined {
  return epochs.find((e) => t >= e.t && t < e.t + STAGE_EPOCH_S);
}

export function fillMorning(log: readonly SmartRing[], epochs: readonly StageEpochRow[]): SmartRing[] {
  return log.map((ring) => {
    if (ring.morning !== null) return ring;
    const stored = covering(epochs, ring.epochT + STAGE_EPOCH_S / 2);
    return stored === undefined ? ring : { ...ring, morning: stored.stage };
  });
}

export function smartWakeAudit(log: readonly SmartRing[]): SmartWakeAudit {
  const judged = log.filter((r) => r.morning !== null);
  return { rings: log.length, judged: judged.length, inDeep: judged.filter((r) => r.morning === 'deep').length };
}
