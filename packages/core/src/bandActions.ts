import {
  Command,
  advertisingNameBody,
  advertisingNameReadBody,
  clockSetDeprecatedBody,
  configReadBody,
  configWriteBody,
  decodeAdvertisingName,
  enterHighFreqSyncBody,
  hapticPatternBody,
  hrProfileBody,
  stopHapticsBody,
  wristBody,
} from '@openhoop/protocol';
import type { CommandGrant, ConfigWriteValue, HelloInfo, Wrist } from '@openhoop/protocol';
import { CLOCK_MAX_DRIFT_S } from './clockDrift';
import type { KeyKind } from './config';
import { valueFromReply } from './config';
import type { Session } from './session';
import { CommandFailedError } from './session';

export const TEST_BUZZ_LOOPS = 1;
export const FIND_BAND_LOOPS = 6;
export const WARN_BUZZ_LOOPS = 2;

const WRITE = { confirmWrite: true } as const;

const WRITE_COMMANDS: Readonly<Record<KeyKind, { set: number; get: number }>> = {
  featureFlags: { set: Command.SET_FF_VALUE, get: Command.GET_FF_VALUE },
  deviceConfig: { set: Command.SET_DEVICE_CONFIG_VALUE, get: Command.GET_DEVICE_CONFIG_VALUE },
};

export async function buzz(session: Session, loops: number): Promise<void> {
  await session.send(Command.RUN_HAPTIC_PATTERN_MAVERICK, hapticPatternBody(loops), WRITE);
}

export async function stopBuzz(session: Session): Promise<void> {
  try {
    await session.send(Command.STOP_HAPTICS, stopHapticsBody(), WRITE);
  } catch (error) {
    if (!(error instanceof CommandFailedError)) throw error;
  }
}

export async function setHeartRateProfile(session: Session, on: boolean): Promise<void> {
  await session.send(Command.TOGGLE_GENERIC_HR_PROFILE, hrProfileBody(on), WRITE);
}

export interface HeartRateBroadcastState {
  on: boolean;
  at: number;
  /** The band said so itself in its hello reply; without it, this is what OpenHoop last set. */
  reported?: boolean;
}

/** Firmware whose hello reply lacks the byte keeps what OpenHoop last set. */
export function trackHeartRateBroadcast(tracked: HeartRateBroadcastState | null, hello: Pick<HelloInfo, 'hrBroadcast'>, nowS: number): HeartRateBroadcastState | null {
  return hello.hrBroadcast === undefined ? tracked : { on: hello.hrBroadcast, at: nowS, reported: true };
}

export async function selectWrist(session: Session, wrist: Wrist): Promise<void> {
  await session.send(Command.SELECT_WRIST, wristBody(wrist), WRITE);
}

export function isWritableValue(value: string | null): value is ConfigWriteValue {
  return value === '1' || value === '2';
}

export function oppositeValue(value: ConfigWriteValue): ConfigWriteValue {
  return value === '1' ? '2' : '1';
}

export async function readConfigValue(session: Session, kind: KeyKind, key: string): Promise<string | null> {
  const reply = await session.send(WRITE_COMMANDS[kind].get, configReadBody(key));
  return valueFromReply(reply.body, key);
}

export class ConfigWriteError extends Error {
  constructor(
    readonly reason: 'not-writable' | 'not-applied',
    readonly before: string | null,
    readonly after: string | null,
  ) {
    super(reason === 'not-writable' ? `value ${String(before)} cannot be restored, so it is not changed` : `the band kept ${String(after)}`);
    this.name = 'ConfigWriteError';
  }
}

export interface ConfigWriteResult {
  before: ConfigWriteValue;
  after: ConfigWriteValue;
}

export function configWriteCommand(kind: KeyKind): number {
  return WRITE_COMMANDS[kind].set;
}

export async function writeConfigValue(
  session: Session,
  kind: KeyKind,
  key: string,
  value: ConfigWriteValue,
  grant: CommandGrant,
  beforeWrite?: (before: ConfigWriteValue) => Promise<void>,
): Promise<ConfigWriteResult> {
  const command = WRITE_COMMANDS[kind].set;
  const before = await readConfigValue(session, kind, key);
  if (!isWritableValue(before)) throw new ConfigWriteError('not-writable', before, null);
  if (before === value) return { before, after: value };
  await beforeWrite?.(before);
  await session.send(command, configWriteBody(key, value), grant);
  const after = await readConfigValue(session, kind, key);
  if (after !== value) throw new ConfigWriteError('not-applied', before, after);
  return { before, after };
}


export interface ClockSyncOptions {
  force?: boolean;
  maxDriftS?: number;
  /** Runs before the clock is set, while the band still shows how far off it was. */
  beforeSet?: (offsetS: number | null) => Promise<void>;
}

export interface ClockSyncResult {
  set: boolean;
  beforeS: number | null;
  afterS: number | null;
}

export class ClockSyncError extends Error {
  constructor(
    readonly beforeS: number | null,
    readonly afterS: number | null,
  ) {
    super(`the band clock is still off after setting it (${String(afterS)} s)`);
    this.name = 'ClockSyncError';
  }
}

function withinDrift(offsetS: number | null, maxDriftS: number): offsetS is number {
  return offsetS !== null && Math.abs(offsetS) <= maxDriftS;
}

export { CLOCK_MAX_DRIFT_S };

export async function syncBandClock(session: Session, nowMs: number, opts: ClockSyncOptions = {}): Promise<ClockSyncResult> {
  const maxDriftS = opts.maxDriftS ?? CLOCK_MAX_DRIFT_S;
  if (!Number.isFinite(maxDriftS) || maxDriftS < 0) throw new RangeError('maxDriftS must be a finite, non-negative number');
  const beforeS = await session.readClockOffset();
  if (opts.force !== true && withinDrift(beforeS, maxDriftS)) return { set: false, beforeS, afterS: beforeS };
  await opts.beforeSet?.(beforeS);
  await session.send(Command.SET_CLOCK_DEPRECATED, clockSetDeprecatedBody(nowMs), WRITE);
  const afterS = await session.readClockOffset();
  if (!withinDrift(afterS, maxDriftS)) throw new ClockSyncError(beforeS, afterS);
  return { set: true, beforeS, afterS };
}

export async function readAdvertisingName(session: Session): Promise<string | null> {
  const reply = await session.send(Command.GET_ADVERTISING_NAME, advertisingNameReadBody());
  return decodeAdvertisingName(reply.body);
}

export interface RenameResult {
  before: string | null;
  after: string;
}

export class RenameError extends Error {
  constructor(
    readonly wanted: string,
    readonly after: string | null,
  ) {
    super(`the band reports the name ${String(after)} instead of ${wanted}`);
    this.name = 'RenameError';
  }
}

export async function renameBand(session: Session, name: string, grant: CommandGrant): Promise<RenameResult> {
  const body = advertisingNameBody(name);
  const before = await readAdvertisingName(session);
  if (before === name) return { before, after: name };
  await session.send(Command.SET_ADVERTISING_NAME, body, grant);
  const after = await readAdvertisingName(session);
  if (after !== name) throw new RenameError(name, after);
  return { before, after };
}

export const HIGH_FREQ_SYNC_PERIOD_S = 300;
export const HIGH_FREQ_SYNC_DURATION_S = 2 * 3600;

export async function enterHighFreqSync(session: Session, periodS = HIGH_FREQ_SYNC_PERIOD_S, durationS = HIGH_FREQ_SYNC_DURATION_S): Promise<void> {
  await session.send(Command.ENTER_HIGH_FREQ_SYNC, enterHighFreqSyncBody(periodS, durationS));
}

export async function exitHighFreqSync(session: Session): Promise<void> {
  await session.send(Command.EXIT_HIGH_FREQ_SYNC);
}
