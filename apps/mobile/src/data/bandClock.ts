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

export const CLOCK_FAR_OFF_S = 60;

export type ClockStanding =
  | { kind: 'unknown' }
  | { kind: 'inStep' }
  | { kind: 'small' | 'far'; direction: 'ahead' | 'behind'; seconds: number };

export function clockStanding(offsetS: number | null): ClockStanding {
  if (offsetS === null || !Number.isFinite(offsetS)) return { kind: 'unknown' };
  const seconds = Math.round(Math.abs(offsetS));
  if (seconds === 0) return { kind: 'inStep' };
  return { kind: seconds >= CLOCK_FAR_OFF_S ? 'far' : 'small', direction: offsetS > 0 ? 'ahead' : 'behind', seconds };
}

export interface OffsetParts {
  sign: '+' | '−' | '';
  minutes: number;
  seconds: number;
}

export function offsetParts(offsetS: number): OffsetParts {
  const total = Math.round(Math.abs(offsetS));
  return { sign: total === 0 ? '' : offsetS > 0 ? '+' : '−', minutes: Math.floor(total / 60), seconds: total % 60 };
}

export function clockWithSeconds(unixS: number, tzOffsetS: number): string {
  const day = (((Math.floor(unixS) + tzOffsetS) % 86_400) + 86_400) % 86_400;
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${pad(Math.floor(day / 3600))}:${pad(Math.floor((day % 3600) / 60))}:${pad(day % 60)}`;
}

export type RenameCheck =
  | { kind: 'empty'; bytes: number; max: number }
  | { kind: 'same'; bytes: number; max: number }
  | { kind: 'over'; bytes: number; max: number }
  | { kind: 'ok'; bytes: number; max: number };

export function renameCheck(name: string, current: string | null): RenameCheck {
  const { bytes, max } = checkBandName(name);
  const trimmed = name.trim();
  if (trimmed.length === 0) return { kind: 'empty', bytes, max };
  if (bytes > max) return { kind: 'over', bytes, max };
  if (current !== null && trimmed === current.trim()) return { kind: 'same', bytes, max };
  return { kind: 'ok', bytes, max };
}

export interface BandNameRecord {
  name: string;
  at: number;
}

export function bandNameKey(deviceId: number): string {
  return `bandName.${deviceId}`;
}

export function parseBandName(raw: string | null): BandNameRecord | null {
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const { name, at } = parsed as Record<string, unknown>;
  if (typeof name !== 'string' || !checkBandName(name).valid) return null;
  if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0) return null;
  return { name, at };
}

export function serializeBandName(record: BandNameRecord): string {
  return JSON.stringify({ name: record.name, at: record.at });
}
