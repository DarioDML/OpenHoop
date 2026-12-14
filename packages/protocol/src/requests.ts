const REVISION_1 = 1;
const KEY_FIELD = 32;
const ASCII_MAX = 0x7f;

export const ALERT_EFFECTS: readonly number[] = [47, 152];
const EFFECT_SLOTS = 8;
export const MAX_HAPTIC_LOOPS = 6;

export type ConfigWriteValue = '1' | '2';

export function asciiField(text: string): Uint8Array {
  if (text.length === 0 || text.length >= KEY_FIELD) throw new RangeError(`field must hold 1 to ${KEY_FIELD - 1} characters`);
  const out = new Uint8Array(KEY_FIELD);
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c > ASCII_MAX) throw new RangeError('field must be ASCII');
    out[i] = c;
  }
  return out;
}

function effectSlots(effects: readonly number[]): Uint8Array {
  if (effects.length > EFFECT_SLOTS) throw new RangeError(`at most ${EFFECT_SLOTS} waveform effects`);
  const out = new Uint8Array(EFFECT_SLOTS);
  effects.forEach((effect, i) => {
    if (!Number.isInteger(effect) || effect < 0 || effect > 0xff) throw new RangeError('waveform effect must be a byte');
    out[i] = effect;
  });
  return out;
}

export function hapticPatternBody(loops: number, effects: readonly number[] = ALERT_EFFECTS): Uint8Array {
  if (!Number.isInteger(loops) || loops < 1 || loops > MAX_HAPTIC_LOOPS) throw new RangeError(`loops must be 1 to ${MAX_HAPTIC_LOOPS}`);
  const out = new Uint8Array(12);
  out[0] = REVISION_1;
  out.set(effectSlots(effects), 1);
  out[11] = loops;
  return out;
}

export function stopHapticsBody(): Uint8Array {
  return Uint8Array.of(REVISION_1);
}

export function configWriteBody(key: string, value: ConfigWriteValue): Uint8Array {
  const out = new Uint8Array(1 + 2 * KEY_FIELD);
  out[0] = REVISION_1;
  out.set(asciiField(key), 1);
  out.set(asciiField(value), 1 + KEY_FIELD);
  return out;
}

export function configReadBody(key: string): Uint8Array {
  const out = new Uint8Array(1 + KEY_FIELD);
  out[0] = REVISION_1;
  out.set(asciiField(key), 1);
  return out;
}

export function hrProfileBody(on: boolean): Uint8Array {
  return Uint8Array.of(on ? 1 : 0);
}

export const MIN_ALARM_LEAD_S = 60;
export const ALARM_SLOT_MIN = 1;
export const ALARM_SLOT_MAX = 6;
const ALARM_REVISION = 4;
const ALARM_SLOT_REVISION = 2;
const ALARM_ALL_SLOTS = 0xff;
const RTC_TICKS_PER_S = 32768;

export interface AlarmHaptics {
  effects: readonly number[];
  effectLoops: number;
  patternLoops: number;
  durationS: number;
}

export const BAND_ALARM_HAPTICS: AlarmHaptics = { effects: ALERT_EFFECTS, effectLoops: 0, patternLoops: 7, durationS: 30 };

function checkSlot(slot: number): number {
  if (!Number.isInteger(slot) || slot < ALARM_SLOT_MIN || slot > ALARM_SLOT_MAX) {
    throw new RangeError(`alarm slot must be ${ALARM_SLOT_MIN} to ${ALARM_SLOT_MAX}`);
  }
  return slot;
}

function byteValue(value: number, name: string): number {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) throw new RangeError(`${name} must be a byte`);
  return value;
}

export function alarmSetBody(slot: number, bandUnixS: number, haptics: AlarmHaptics = BAND_ALARM_HAPTICS): Uint8Array {
  if (!Number.isFinite(bandUnixS) || bandUnixS <= 0 || bandUnixS >= 2 ** 32) throw new RangeError('alarm time must be a positive u32 unix time');
  if (!Number.isInteger(haptics.effectLoops) || haptics.effectLoops < 0 || haptics.effectLoops > 0xffff) throw new RangeError('effect loops must be a u16');
  const out = new Uint8Array(21);
  const view = new DataView(out.buffer);
  const whole = Math.floor(bandUnixS);
  out[0] = ALARM_REVISION;
  out[1] = checkSlot(slot);
  view.setUint32(2, whole, true);
  view.setUint16(6, Math.min(RTC_TICKS_PER_S - 1, Math.floor((bandUnixS - whole) * RTC_TICKS_PER_S)), true);
  out.set(effectSlots(haptics.effects), 8);
  view.setUint16(16, haptics.effectLoops, true);
  out[18] = byteValue(haptics.patternLoops, 'pattern loops');
  out[19] = byteValue(haptics.durationS, 'duration');
  out[20] = 0;
  return out;
}

export function alarmGetBody(slot: number): Uint8Array {
  return Uint8Array.of(ALARM_REVISION, checkSlot(slot));
}

export function alarmRunBody(slot: number): Uint8Array {
  return Uint8Array.of(ALARM_SLOT_REVISION, checkSlot(slot));
}

export function alarmDisableBody(slot: number | 'all'): Uint8Array {
  return Uint8Array.of(ALARM_SLOT_REVISION, slot === 'all' ? ALARM_ALL_SLOTS : checkSlot(slot));
}

export interface AlarmReading {
  active: boolean;
  bandUnixS: number;
}

export function decodeAlarmReading(body: Uint8Array): AlarmReading | null {
  if (body.length < 6 || body[0] !== ALARM_REVISION) return null;
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
  return { active: body[1] === 1, bandUnixS: view.getUint32(2, true) };
}

export const ALARM_STATUS = [
  'unknown',
  'valid-input-pattern',
  'invalid-waveform-effect',
  'invalid-loop-count',
  'invalid-duration',
  'played-successfully',
  'haptics-failure',
  'haptics-timeout',
  'haptics-busy',
  'haptics-stopped',
  'invalid-alarm-time',
  'invalid-alarm-id',
] as const;

export type AlarmStatus = (typeof ALARM_STATUS)[number] | `code-${number}`;

const REJECTIONS: ReadonlySet<AlarmStatus> = new Set<AlarmStatus>([
  'invalid-waveform-effect',
  'invalid-loop-count',
  'invalid-duration',
  'invalid-alarm-time',
  'invalid-alarm-id',
]);

export function decodeAlarmStatus(body: Uint8Array): AlarmStatus | null {
  const code = body[1];
  if (code === undefined) return null;
  return ALARM_STATUS[code] ?? `code-${code}`;
}

export function isAlarmRejection(status: AlarmStatus | null): boolean {
  return status !== null && REJECTIONS.has(status);
}

export const HAPTICS_TERMINATION = ['expired', 'error', 'stopped'] as const;
export type HapticsTermination = (typeof HAPTICS_TERMINATION)[number] | `code-${number}`;

export function decodeHapticsTermination(payload: Uint8Array): HapticsTermination | null {
  const code = payload[1];
  if (code === undefined) return null;
  return HAPTICS_TERMINATION[code] ?? `code-${code}`;
}

export type Wrist = 'left' | 'right';
export type LabradorOperation = 'stop' | 'start' | 'restart';

const WRIST_CODE: Readonly<Record<Wrist, number>> = { right: 1, left: 2 };
const LABRADOR_OPERATION: Readonly<Record<LabradorOperation, number>> = { stop: 1, start: 2, restart: 3 };

export function wristBody(wrist: Wrist): Uint8Array {
  return Uint8Array.of(REVISION_1, WRIST_CODE[wrist]);
}

export function labradorSwitchBody(on: boolean): Uint8Array {
  return Uint8Array.of(REVISION_1, on ? 1 : 0);
}

export function labradorGenerationBody(operation: LabradorOperation): Uint8Array {
  return Uint8Array.of(REVISION_1, LABRADOR_OPERATION[operation]);
}

const HIGH_FREQ_SYNC_REVISION = 2;
export const HIGH_FREQ_SYNC_MIN_PERIOD_S = 61;
export const HIGH_FREQ_SYNC_MAX_PERIOD_S = 0xffff;
export const HIGH_FREQ_SYNC_MAX_DURATION_S = 28_799;

export function enterHighFreqSyncBody(periodS: number, durationS: number): Uint8Array {
  if (!Number.isInteger(periodS) || periodS < HIGH_FREQ_SYNC_MIN_PERIOD_S || periodS > HIGH_FREQ_SYNC_MAX_PERIOD_S) {
    throw new RangeError(`high-frequency sync period must be ${HIGH_FREQ_SYNC_MIN_PERIOD_S} to ${HIGH_FREQ_SYNC_MAX_PERIOD_S} s`);
  }
  if (!Number.isInteger(durationS) || durationS < 1 || durationS > HIGH_FREQ_SYNC_MAX_DURATION_S) {
    throw new RangeError(`high-frequency sync duration must be 1 to ${HIGH_FREQ_SYNC_MAX_DURATION_S} s`);
  }
  const out = new Uint8Array(5);
  const view = new DataView(out.buffer);
  out[0] = HIGH_FREQ_SYNC_REVISION;
  view.setUint16(1, periodS, true);
  view.setUint16(3, durationS, true);
  return out;
}

const RAW_SESSION_REVISION = 2;
export const RAW_SESSION_MIN_MS = 10;
export const RAW_SESSION_MAX_MS = 86_400_000;

export function streamSwitchBody(on: boolean): Uint8Array {
  return Uint8Array.of(REVISION_1, on ? 1 : 0);
}

export function rawSessionBody(durationMs: number): Uint8Array {
  if (!Number.isInteger(durationMs) || durationMs < RAW_SESSION_MIN_MS || durationMs > RAW_SESSION_MAX_MS) {
    throw new RangeError(`raw session duration must be ${RAW_SESSION_MIN_MS} to ${RAW_SESSION_MAX_MS} ms`);
  }
  const out = new Uint8Array(5);
  out[0] = RAW_SESSION_REVISION;
  new DataView(out.buffer).setUint32(1, durationMs, true);
  return out;
}

export interface RawDataStartReply {
  revision: number;
  durationMs: number;
}

/** The duration is the one set on SUCCESS, and what is left of the running session on FAILURE. */
export function decodeRawDataStartReply(body: Uint8Array): RawDataStartReply | null {
  const revision = body[0];
  if (body.length < 5 || (revision !== REVISION_1 && revision !== RAW_SESSION_REVISION)) return null;
  return { revision, durationMs: new DataView(body.buffer, body.byteOffset, body.byteLength).getUint32(1, true) };
}

export function rawStopBody(): Uint8Array {
  return Uint8Array.of(REVISION_1);
}

export function realtimeHrBody(on: boolean): Uint8Array {
  return Uint8Array.of(on ? 1 : 0);
}

export function realtimeStepsBody(on: boolean): Uint8Array {
  return Uint8Array.of(on ? 1 : 0);
}

export function imuHistoricalBody(on: boolean): Uint8Array {
  return streamSwitchBody(on);
}

export function opticalDataBody(on: boolean): Uint8Array {
  return streamSwitchBody(on);
}

export function persistentRawBody(on: boolean): Uint8Array {
  return streamSwitchBody(on);
}

const FORCE_TRIM_ALL = 0xfe;
const FORCE_TRIM_LENGTH = 8;

export function forceTrimAllBody(): Uint8Array {
  return new Uint8Array(FORCE_TRIM_LENGTH).fill(FORCE_TRIM_ALL);
}

const MS_PER_S = 1000;
const I32_MAX = 2 ** 31 - 1;

export interface ClockParts {
  wholeSeconds: number;
  subseconds: number;
}

export function clockParts(unixMs: number): ClockParts {
  if (!Number.isFinite(unixMs) || unixMs < 0) throw new RangeError('clock time must be a finite, non-negative unix time in ms');
  const wholeSeconds = Math.floor(unixMs / MS_PER_S);
  if (wholeSeconds > I32_MAX) throw new RangeError('clock time must fit a signed 32-bit count of seconds');
  return { wholeSeconds, subseconds: Math.floor(((unixMs % MS_PER_S) * RTC_TICKS_PER_S) / MS_PER_S) };
}

export function clockSetDeprecatedBody(unixMs: number): Uint8Array {
  const { wholeSeconds, subseconds } = clockParts(unixMs);
  const out = new Uint8Array(8);
  const view = new DataView(out.buffer);
  view.setInt32(0, wholeSeconds, true);
  view.setInt32(4, subseconds, true);
  return out;
}

export function clockSetRev2Body(unixMs: number): Uint8Array {
  const { wholeSeconds, subseconds } = clockParts(unixMs);
  const out = new Uint8Array(7);
  const view = new DataView(out.buffer);
  out[0] = REVISION_1;
  view.setInt32(1, wholeSeconds, true);
  view.setUint16(5, subseconds, true);
  return out;
}

export const ADVERTISING_NAME_MAX_BYTES = 15;

export function utf8Bytes(text: string): Uint8Array {
  const out: number[] = [];
  for (const char of text) {
    const cp = char.codePointAt(0) ?? 0;
    if (cp >= 0xd800 && cp <= 0xdfff) throw new RangeError('text holds an unpaired surrogate');
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return Uint8Array.from(out);
}

function continuation(bytes: Uint8Array, at: number): number | null {
  const b = bytes[at];
  return b !== undefined && (b & 0xc0) === 0x80 ? b & 0x3f : null;
}

export function utf8Text(bytes: Uint8Array): string | null {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i] ?? 0;
    let cp: number;
    let size: number;
    let min: number;
    if (b < 0x80) [cp, size, min] = [b, 1, 0];
    else if ((b & 0xe0) === 0xc0) [cp, size, min] = [b & 0x1f, 2, 0x80];
    else if ((b & 0xf0) === 0xe0) [cp, size, min] = [b & 0x0f, 3, 0x800];
    else if ((b & 0xf8) === 0xf0) [cp, size, min] = [b & 0x07, 4, 0x10000];
    else return null;
    for (let k = 1; k < size; k++) {
      const part = continuation(bytes, i + k);
      if (part === null) return null;
      cp = (cp << 6) | part;
    }
    if (cp < min || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return null;
    out += String.fromCodePoint(cp);
    i += size;
  }
  return out;
}

export function advertisingNameBytes(name: string): Uint8Array {
  const bytes = utf8Bytes(name);
  if (bytes.length < 1 || bytes.length > ADVERTISING_NAME_MAX_BYTES) {
    throw new RangeError(`band name must be 1 to ${ADVERTISING_NAME_MAX_BYTES} UTF-8 bytes`);
  }
  return bytes;
}

export function advertisingNameBody(name: string): Uint8Array {
  const bytes = advertisingNameBytes(name);
  const out = new Uint8Array(2 + bytes.length);
  out[0] = REVISION_1;
  out[1] = bytes.length;
  out.set(bytes, 2);
  return out;
}

export function advertisingNameReadBody(): Uint8Array {
  return Uint8Array.of(REVISION_1);
}

const NAME_REPLY_LENGTH_AT = 2;

/** The band replies [01][01][length][name][00][padding]; the length counts the closing zero. */
export function decodeAdvertisingName(body: Uint8Array): string | null {
  const length = body[NAME_REPLY_LENGTH_AT] ?? 0;
  const start = NAME_REPLY_LENGTH_AT + 1;
  if (length < 1 || length > ADVERTISING_NAME_MAX_BYTES + 1 || body.length < start + length) return null;
  let end = start + length;
  while (end > start && body[end - 1] === 0) end -= 1;
  if (end === start || end - start > ADVERTISING_NAME_MAX_BYTES) return null;
  return utf8Text(body.subarray(start, end));
}
