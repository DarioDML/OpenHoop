import { describe, expect, it } from 'vitest';
import schema from '../src/schema/whoop5_protocol.json';
import {
  ADVERTISING_NAME_MAX_BYTES,
  Command,
  ConfirmationRequiredError,
  advertisingNameBody,
  advertisingNameReadBody,
  buildCommand,
  clockParts,
  clockSetDeprecatedBody,
  clockSetRev2Body,
  commandClass,
  commandName,
  decodeAdvertisingName,
  decodeFrame,
  fromHex,
  forceTrimAllBody,
  imuHistoricalBody,
  opticalDataBody,
  persistentRawBody,
  realtimeHrBody,
  realtimeStepsBody,
  toHex,
  utf8Bytes,
  utf8Text,
} from '../src/index';

describe('command registry additions', () => {
  it('names and classifies TOGGLE_REALTIME_STEPS as a session command', () => {
    expect(Command.TOGGLE_REALTIME_STEPS).toBe(160);
    expect(commandName(160)).toBe('TOGGLE_REALTIME_STEPS');
    expect(commandClass(160)).toBe('session');
  });

  it('keeps the existing classes of the clock, name and high-frequency sync commands', () => {
    expect(commandClass(Command.SET_CLOCK_DEPRECATED)).toBe('write');
    expect(commandClass(Command.SET_CLOCK)).toBe('write');
    expect(commandClass(Command.SET_ADVERTISING_NAME)).toBe('dangerous');
    expect(commandClass(Command.GET_ADVERTISING_NAME)).toBe('read');
    expect(commandClass(Command.ENTER_HIGH_FREQ_SYNC)).toBe('session');
    expect(commandClass(Command.EXIT_HIGH_FREQ_SYNC)).toBe('session');
    expect(commandClass(Command.FORCE_TRIM)).toBe('dangerous');
  });

  it('keeps owner-supplied names apart from the tagged command table', () => {
    expect(Object.keys(schema.commands)).not.toContain('160');
    expect(schema.owner_supplied_commands.evidence).toEqual(['owner']);
    expect(Object.keys(schema.evidence_tiers)).toContain('owner');
  });

  it('still gates the rename behind the exact command name', () => {
    const body = advertisingNameBody('Band');
    expect(() => buildCommand(Command.SET_ADVERTISING_NAME, body)).toThrow(ConfirmationRequiredError);
    expect(() => buildCommand(Command.SET_ADVERTISING_NAME, body, 0, { confirmWrite: true })).toThrow(ConfirmationRequiredError);
    expect(() => buildCommand(Command.SET_ADVERTISING_NAME, body, 0, { confirmDangerous: 'SET_ADVERTISING_NAME' })).not.toThrow();
    expect(() => buildCommand(Command.SET_CLOCK_DEPRECATED, clockSetDeprecatedBody(0))).toThrow(ConfirmationRequiredError);
  });
});

describe('switch bodies', () => {
  it('builds one-byte live switches', () => {
    expect(toHex(realtimeHrBody(true))).toBe('01');
    expect(toHex(realtimeHrBody(false))).toBe('00');
    expect(toHex(realtimeStepsBody(true))).toBe('01');
    expect(toHex(realtimeStepsBody(false))).toBe('00');
  });

  it('builds revision-1 two-byte switches', () => {
    expect(toHex(imuHistoricalBody(true))).toBe('0101');
    expect(toHex(opticalDataBody(false))).toBe('0100');
    expect(toHex(persistentRawBody(true))).toBe('0101');
  });

  it('builds the trim-all marker', () => {
    expect(toHex(forceTrimAllBody())).toBe('fefefefefefefefe');
  });
});

describe('clock bodies', () => {
  it('splits a time into whole seconds and 1/32768 s ticks', () => {
    expect(clockParts(1_000_000_000_000)).toEqual({ wholeSeconds: 1_000_000_000, subseconds: 0 });
    expect(clockParts(1_000_000_000_500)).toEqual({ wholeSeconds: 1_000_000_000, subseconds: 16_384 });
    expect(clockParts(999)).toEqual({ wholeSeconds: 0, subseconds: 32_735 });
    expect(clockParts(0)).toEqual({ wholeSeconds: 0, subseconds: 0 });
  });

  it('writes the deprecated layout as two little-endian i32', () => {
    expect(toHex(clockSetDeprecatedBody(1_000_000_000_500))).toBe('00ca9a3b' + '00400000');
  });

  it('writes the revision-2 layout with a revision byte and a u16 fraction', () => {
    const body = clockSetRev2Body(1_000_000_000_250);
    expect(body.length).toBe(7);
    expect(toHex(body)).toBe('01' + '00ca9a3b' + '0020');
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 31 * 1000])('rejects %d', (bad) => {
    expect(() => clockSetDeprecatedBody(bad)).toThrow(RangeError);
    expect(() => clockSetRev2Body(bad)).toThrow(RangeError);
  });

  it('accepts the last second a signed 32-bit count holds', () => {
    expect(clockParts((2 ** 31 - 1) * 1000).wholeSeconds).toBe(2 ** 31 - 1);
  });
});

describe('advertising name', () => {
  it('encodes UTF-8 with a revision and length byte', () => {
    expect(toHex(advertisingNameBody('Band'))).toBe('0104' + '42616e64');
    expect(toHex(advertisingNameBody('é'))).toBe('0102' + 'c3a9');
    expect(toHex(advertisingNameReadBody())).toBe('01');
  });

  it('counts bytes, not characters', () => {
    expect(utf8Bytes('a'.repeat(ADVERTISING_NAME_MAX_BYTES)).length).toBe(15);
    expect(() => advertisingNameBody('a'.repeat(16))).toThrow(RangeError);
    expect(() => advertisingNameBody('é'.repeat(8))).toThrow(RangeError);
    expect(advertisingNameBody('é'.repeat(7)).length).toBe(16);
    expect(utf8Bytes('😀').length).toBe(4);
  });

  it('rejects an empty name and lone surrogates', () => {
    expect(() => advertisingNameBody('')).toThrow(RangeError);
    expect(() => utf8Bytes('\ud800')).toThrow(RangeError);
  });

  it('reads the reply the band sends: two leading bytes, a length that counts the closing zero, then padding', () => {
    const packet = decodeFrame(fromHex('aa011c00010023d124968d1a0101010e4f70656e486f6f70205465737400000003cc6eab'));
    if (packet.kind !== 'commandResponse') throw new Error(`expected a command response, got ${packet.kind}`);
    expect(packet.commandName).toBe('GET_ADVERTISING_NAME');
    expect(decodeAdvertisingName(packet.body)).toBe('OpenHoop Test');
  });

  it('decodes names of every length and script', () => {
    for (const name of ['B', 'Bänd 2', '😀 A', 'x'.repeat(15)]) {
      const bytes = utf8Bytes(name);
      expect(decodeAdvertisingName(Uint8Array.of(1, 1, bytes.length + 1, ...bytes, 0, 0, 0))).toBe(name);
    }
  });

  it('accepts a length without the closing zero', () => {
    expect(decodeAdvertisingName(Uint8Array.of(1, 1, 4, 0x42, 0x61, 0x6e, 0x64))).toBe('Band');
  });

  it('returns null for bodies it does not understand', () => {
    expect(decodeAdvertisingName(new Uint8Array(0))).toBeNull();
    expect(decodeAdvertisingName(Uint8Array.of(1, 1))).toBeNull();
    expect(decodeAdvertisingName(Uint8Array.of(1, 1, 0))).toBeNull();
    expect(decodeAdvertisingName(Uint8Array.of(1, 1, 1, 0))).toBeNull();
    expect(decodeAdvertisingName(Uint8Array.of(1, 1, 5, 0x41))).toBeNull();
    expect(decodeAdvertisingName(Uint8Array.of(1, 1, 17, ...new Uint8Array(17).fill(0x41)))).toBeNull();
    expect(decodeAdvertisingName(Uint8Array.of(1, 1, 2, 0xff, 0))).toBeNull();
  });

  it('rejects malformed UTF-8', () => {
    expect(utf8Text(Uint8Array.of(0xc3))).toBeNull();
    expect(utf8Text(Uint8Array.of(0xc0, 0x80))).toBeNull();
    expect(utf8Text(Uint8Array.of(0xed, 0xa0, 0x80))).toBeNull();
    expect(utf8Text(Uint8Array.of(0x41, 0xc3, 0xa9))).toBe('Aé');
  });
});
