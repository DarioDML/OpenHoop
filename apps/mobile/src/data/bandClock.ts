import { ADVERTISING_NAME_MAX_BYTES, utf8Bytes } from '@openhoop/protocol';
export { CLOCK_MAX_DRIFT_S } from '@openhoop/core/clock-drift';

export type ClockSyncOutcome = 'set' | 'in-sync' | 'failed';

export interface ClockSyncRecord {
  at: number;
  outcome: ClockSyncOutcome;
  beforeS: number | null;
  afterS: number | null;
}

const OUTCOMES: readonly ClockSyncOutcome[] = ['set', 'in-sync', 'failed'];

export function clockSyncKey(deviceId: number): string {
  return `bandClock.${deviceId}`;
}

function isOffset(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

function isOutcome(value: unknown): value is ClockSyncOutcome {
  return typeof value === 'string' && (OUTCOMES as readonly string[]).includes(value);
}

export function parseClockSync(raw: string | null): ClockSyncRecord | null {
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const { at, outcome, beforeS, afterS } = parsed as Record<string, unknown>;
  if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0 || !isOutcome(outcome)) return null;
  return { at, outcome, beforeS: isOffset(beforeS) ? beforeS : null, afterS: isOffset(afterS) ? afterS : null };
}

export function serializeClockSync(record: ClockSyncRecord): string {
  return JSON.stringify({ at: record.at, outcome: record.outcome, beforeS: record.beforeS, afterS: record.afterS });
}

export interface NameCheck {
  bytes: number;
  max: number;
  valid: boolean;
}

export function checkBandName(name: string): NameCheck {
  const trimmed = name.trim();
  let bytes: number;
  try {
    bytes = utf8Bytes(trimmed).length;
  } catch {
    return { bytes: ADVERTISING_NAME_MAX_BYTES + 1, max: ADVERTISING_NAME_MAX_BYTES, valid: false };
  }
  return { bytes, max: ADVERTISING_NAME_MAX_BYTES, valid: bytes >= 1 && bytes <= ADVERTISING_NAME_MAX_BYTES };
}
