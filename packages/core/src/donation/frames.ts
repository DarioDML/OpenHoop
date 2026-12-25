import { FrameError, PACK_SOC_EVENT, decodeFrame, type Packet } from '@openhoop/protocol';

import { recordOf } from '@openhoop/protocol/guards';
import { placedPacket } from '../clockRestart';
import { consoleSpans, type ConsolePiece, type ConsoleSpan } from '../consoleLines';
import type { DeviceRow } from '../store/types';

export const REMOVAL_REASONS = [
  'identityCommand',
  'identityEvent',
  'serialText',
  'addressText',
  'knownText',
  'consoleIdentity',
  'consolePartial',
  'beforeOwner',
  'invalid',
  'duplicate',
  'untimed',
  'corruptChunk',
] as const;
export type RemovalReason = (typeof REMOVAL_REASONS)[number];
export type RemovalCounts = Record<RemovalReason, number>;

const COMMAND_PACKET = 35;
const COMMAND_RESPONSE_PACKET = 36;
const PACKET_TYPE_OFFSET = 8;
const COMMAND_OFFSET = 10;
const IDENTITY_RESPONSE_COMMANDS: ReadonlySet<number> = new Set([35, 145, 76, 77, 140, 141, 151]);
const IDENTITY_OUTGOING_COMMANDS: ReadonlySet<number> = new Set([77, 140]);
const IDENTITY_EVENTS: ReadonlySet<number> = new Set([61, 62, 109]);
const SERIAL_TEXT = /(?:5A[GM]|MGB)[0-9]{6,}/;
const ADDRESS_TEXT = /(?:[0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}/;
const KNOWN_MIN_LENGTH = 6;
const TEXT_SLICE = 4_096;
const CRC_BYTES = 4;
const CONSOLE_LINE_START = /^\d+,\s/;
const CONSOLE_IDENTITY_TEXT: readonly RegExp[] = [
  new RegExp(SERIAL_TEXT.source, 'i'),
  /[A-Z]{3}[0-9][A-Z]{2}[0-9]{7}/i,
  /(?:[0-9A-F]{2}[:-]){2,}[0-9A-F]{2}/i,
  /\b(?:[0-9A-F]{2} ){5}[0-9A-F]{2}\b/i,
  /\b[0-9A-F]{4}\.[0-9A-F]{4}\.[0-9A-F]{4}\b/i,
  /(?:\b|0x)[0-9A-F]{12,}\b/i,
  /(?:addr(?:ess)?|mac|\b(?:uu)?id|\bs\/?n)\s*[:=]/i,
  /advertising name|name\s*[:=]/i,
  /serial/i,
  /whoop[\s_-]+\w/i,
];

export function emptyRemovalCounts(): RemovalCounts {
  return recordOf(REMOVAL_REASONS, () => 0);
}

const MAC_ADDRESS = /^[0-9A-Fa-f]{2}(?:[:-][0-9A-Fa-f]{2}){5}$/;

function addressForms(bleId: string | undefined): string[] {
  if (bleId === undefined || !MAC_ADDRESS.test(bleId.trim())) return [];
  const bytes = bleId
    .trim()
    .split(/[:-]/)
    .map((pair) => Number.parseInt(pair, 16));
  return [bytes, [...bytes].reverse()].flatMap((order) => {
    const hex = order.map((byte) => byte.toString(16).padStart(2, '0')).join('');
    return [String.fromCharCode(...order), hex, hex.toUpperCase()];
  });
}

export function knownIdentityValues(devices: readonly (Pick<DeviceRow, 'serial' | 'name'> & { bleId?: string })[]): string[] {
  const values = new Set<string>();
  for (const device of devices) {
    for (const value of [device.serial, device.name]) {
      const trimmed = value?.trim() ?? '';
      if (trimmed.length >= KNOWN_MIN_LENGTH) values.add(trimmed);
    }
    for (const form of addressForms(device.bleId)) values.add(form);
  }
  return [...values];
}

function latin1(frame: Uint8Array): string {
  let text = '';
  for (let offset = 0; offset < frame.length; offset += TEXT_SLICE) {
    text += String.fromCharCode(...frame.subarray(offset, offset + TEXT_SLICE));
  }
  return text;
}

/** Every serial and address has at least this many digits, hex letters or colons in a row. */
const TEXT_RUN = 6;
const IN_TEXT_RUN = 1;
const IN_KNOWN_VALUE = 2;

function isTextRunByte(byte: number): boolean {
  return (byte >= 0x30 && byte <= 0x3a) || (byte >= 0x41 && byte <= 0x46) || (byte >= 0x61 && byte <= 0x66);
}

function holdsAt(frame: Uint8Array, value: Uint8Array, start: number): boolean {
  return start >= 0 && start + value.length <= frame.length && value.every((byte, i) => frame[start + i] === byte);
}

/**
 * Whether a frame can hold a serial, an address or a known value. It may say yes to a frame that holds none, but never no
 * to one that does: it looks at one byte in every `stride`, and whatever is searched for is at least that long.
 */
function identityScan(known: readonly string[]): (frame: Uint8Array) => boolean {
  const values = known.filter((value) => /^[\0-\xff]*$/.test(value)).map((value) => Uint8Array.from(value, (c) => c.charCodeAt(0)));
  const stride = Math.min(TEXT_RUN, ...values.map((value) => value.length));
  if (stride === 0) return () => true;
  const kinds = Uint8Array.from({ length: 256 }, (_, byte) => (isTextRunByte(byte) ? IN_TEXT_RUN : 0));
  for (const value of values) for (const byte of value.subarray(0, stride)) kinds[byte] = (kinds[byte] ?? 0) | IN_KNOWN_VALUE;

  const inTextRun = (frame: Uint8Array, at: number): boolean => ((kinds[frame[at] ?? 0] ?? 0) & IN_TEXT_RUN) !== 0;
  const longTextRun = (frame: Uint8Array, at: number): boolean => {
    let start = at;
    let end = at + 1;
    while (start > 0 && inTextRun(frame, start - 1)) start -= 1;
    while (end < frame.length && inTextRun(frame, end)) end += 1;
    return end - start >= TEXT_RUN;
  };
  const knownValue = (frame: Uint8Array, at: number): boolean =>
    values.some((value) => {
      for (let i = 0; i < stride; i += 1) if (value[i] === frame[at] && holdsAt(frame, value, at - i)) return true;
      return false;
    });

  return (frame) => {
    const { length } = frame;
    for (let at = stride - 1; at < length; at += stride) {
      const kind = kinds[frame[at] ?? 0] ?? 0;
      if (kind === 0) continue;
      if ((kind & IN_TEXT_RUN) !== 0 && longTextRun(frame, at)) return true;
      if ((kind & IN_KNOWN_VALUE) !== 0 && knownValue(frame, at)) return true;
    }
    return false;
  };
}

export type IdentityFilter = (frame: Uint8Array, packet: Packet) => RemovalReason | null;

export function identityFilter(known: readonly string[]): IdentityFilter {
  const mayHoldText = identityScan(known);
  return (frame, packet) => {
    const packetType = frame[PACKET_TYPE_OFFSET];
    const command = frame[COMMAND_OFFSET] ?? -1;
    if (packetType === COMMAND_RESPONSE_PACKET && IDENTITY_RESPONSE_COMMANDS.has(command)) return 'identityCommand';
    if (packetType === COMMAND_PACKET && IDENTITY_OUTGOING_COMMANDS.has(command)) return 'identityCommand';
    if (packet.kind === 'event' && IDENTITY_EVENTS.has(packet.event)) return 'identityEvent';
    if (packet.kind === 'packEvent' && (packet.event !== PACK_SOC_EVENT || packet.pack === undefined)) return 'identityEvent';
    if (!mayHoldText(frame)) return null;
    const text = latin1(frame);
    if (SERIAL_TEXT.test(text)) return 'serialText';
    if (ADDRESS_TEXT.test(text)) return 'addressText';
    if (known.some((value) => text.includes(value))) return 'knownText';
    return null;
  };
}

export function identityReason(frame: Uint8Array, packet: Packet, known: readonly string[]): RemovalReason | null {
  return identityFilter(known)(frame, packet);
}

export function duplicateKey(frame: Uint8Array, t: number): string {
  return `${t}:${frame.length}:${frameHex(frame.subarray(frame.length - CRC_BYTES))}`;
}

interface ConsoleEntry extends ConsolePiece {
  copies: TimedFrame[];
}

function spanReason(span: ConsoleSpan<ConsoleEntry>, known: readonly string[]): RemovalReason | null {
  const lower = span.text.toLowerCase();
  if (CONSOLE_IDENTITY_TEXT.some((pattern) => pattern.test(span.text)) || known.some((value) => lower.includes(value))) {
    return 'consoleIdentity';
  }
  if (span.end !== 'newline' || (!span.startSeen && !CONSOLE_LINE_START.test(span.text))) return 'consolePartial';
  return null;
}

export function consoleLineReasons(frames: readonly TimedFrame[], known: readonly string[]): Map<TimedFrame, RemovalReason> {
  const byKey = new Map<string, ConsoleEntry>();
  const stream: ConsoleEntry[] = [];
  for (const entry of frames) {
    if (entry.packet.kind !== 'console') continue;
    const key = duplicateKey(entry.frame, entry.t);
    const first = byKey.get(key);
    if (first !== undefined) {
      first.copies.push(entry);
      continue;
    }
    const piece: ConsoleEntry = { t: entry.t, sequence: entry.packet.consoleSequence, text: entry.packet.text, copies: [entry] };
    byKey.set(key, piece);
    stream.push(piece);
  }
  const lowered = known.map((value) => value.toLowerCase());
  const reasons = new Map<TimedFrame, RemovalReason>();
  for (const span of consoleSpans(stream)) {
    const reason = spanReason(span, lowered);
    if (reason === null) continue;
    for (const piece of span.fragments) {
      for (const copy of piece.copies) {
        if (reasons.get(copy) !== 'consoleIdentity') reasons.set(copy, reason);
      }
    }
  }
  return reasons;
}

export interface DayFrame {
  frame: Uint8Array;
  t: number;
}

export interface TimedFrame extends DayFrame {
  packet: Packet;
}

function bandTime(packet: Packet): number | null {
  return 'unixS' in packet && packet.unixS > 0 ? packet.unixS : null;
}

function decodeOrNull(frame: Uint8Array): Packet | null {
  try {
    return decodeFrame(frame);
  } catch (error) {
    if (error instanceof FrameError) return null;
    throw error;
  }
}

export function timeChunkFrames(frames: readonly Uint8Array[], removed: RemovalCounts, restartOffsetS: number | null = null): TimedFrame[] {
  const decoded: { frame: Uint8Array; packet: Packet; t: number | null }[] = [];
  for (const frame of frames) {
    const packet = decodeOrNull(frame);
    if (packet === null) {
      removed.invalid += 1;
      continue;
    }
    decoded.push({ frame, packet, t: bandTime(placedPacket(packet, restartOffsetS)) });
  }
  const firstTime = decoded.find((entry) => entry.t !== null)?.t ?? null;
  if (firstTime === null) {
    removed.untimed += decoded.length;
    return [];
  }
  let previous = firstTime;
  return decoded.map((entry) => {
    if (entry.t !== null) previous = entry.t;
    return { frame: entry.frame, packet: entry.packet, t: entry.t ?? previous };
  });
}

const HEX_PAIRS: readonly string[] = Array.from({ length: 256 }, (_, byte) => byte.toString(16).padStart(2, '0'));

export function frameHex(frame: Uint8Array): string {
  let hex = '';
  for (const byte of frame) hex += HEX_PAIRS[byte] ?? '';
  return hex;
}
