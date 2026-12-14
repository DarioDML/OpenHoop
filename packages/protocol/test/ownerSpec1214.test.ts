import { describe, expect, it } from 'vitest';
import schema from '../src/schema/whoop5_protocol.json';
import {
  Command,
  buildCommand,
  commandClass,
  commandName,
  clockSetDeprecatedBody,
  clockSetRev2Body,
  decodeEventDetail,
  decodeRawDataStartReply,
  enterHighFreqSyncBody,
  fromHex,
  labradorSwitchBody,
  rawSessionBody,
  toHex,
} from '../src/index';

describe('enterHighFreqSyncBody', () => {
  it('writes [02][period u16][duration u16], little-endian', () => {
    expect(toHex(enterHighFreqSyncBody(300, 7200))).toBe('02' + '2c01' + '201c');
  });

  it('takes the limits the band enforces', () => {
    expect(toHex(enterHighFreqSyncBody(61, 1))).toBe('02' + '3d00' + '0100');
    expect(toHex(enterHighFreqSyncBody(0xffff, 28_799))).toBe('02' + 'ffff' + '7f70');
  });

  it.each([
    [60, 7200],
    [0x10000, 7200],
    [300.5, 7200],
    [Number.NaN, 7200],
    [300, 0],
    [300, 28_800],
    [300, 1.5],
    [300, Number.POSITIVE_INFINITY],
  ])('refuses a period of %s s with a duration of %s s', (periodS, durationS) => {
    expect(() => enterHighFreqSyncBody(periodS, durationS)).toThrow(RangeError);
  });
});

describe('START_RAW_DATA', () => {
  it('asks for 10 ms to one day', () => {
    expect(toHex(rawSessionBody(10))).toBe('020a000000');
    expect(toHex(rawSessionBody(86_400_000))).toBe('02005c2605');
    expect(() => rawSessionBody(9)).toThrow(RangeError);
    expect(() => rawSessionBody(86_400_001)).toThrow(RangeError);
  });

  it('reads the revision and the duration from the reply', () => {
    expect(decodeRawDataStartReply(fromHex('01005c2605'))).toEqual({ revision: 1, durationMs: 86_400_000 });
    expect(decodeRawDataStartReply(fromHex('0280cba400'))).toEqual({ revision: 2, durationMs: 10_800_000 });
  });

  it('reads the reply as captured on the MG, with two bytes of padding', () => {
    expect(decodeRawDataStartReply(fromHex('01005c26050000'))).toEqual({ revision: 1, durationMs: 86_400_000 });
  });

  it('reads a reply that does not start at the front of its buffer', () => {
    expect(decodeRawDataStartReply(fromHex('ffff01005c2605').subarray(2))).toEqual({ revision: 1, durationMs: 86_400_000 });
  });

  it.each(['', '010000', '01005c26', '00005c2605', '03005c2605'])('gives nothing for the body "%s"', (hex) => {
    expect(decodeRawDataStartReply(fromHex(hex))).toBeNull();
  });
});

describe('event 63 temperatures', () => {
  it('calls offset 5 ambient and offset 7 the battery cell', () => {
    expect(decodeEventDetail(63, fromHex('03' + '0000' + '0000' + 'fa00' + '4a01' + '0000' + '00'))).toMatchObject({ ambientTempC: 25, cellTempC: 33 });
  });

  it('names byte 11 as reserved', () => {
    expect(schema.event_48.payloads['63'].fields).toContainEqual(expect.objectContaining({ name: 'reserved_11', offset: 11, type: 'u8' }));
  });
});

describe('raw ECG commands', () => {
  it.each([
    [126, 'TOGGLE_LABRADOR_RAW_REALTIME'],
    [127, 'TOGGLE_LABRADOR_RAW_GENERATION'],
  ] as const)('names %i %s, a session command with the body [01][on]', (command, name) => {
    expect(Command[name]).toBe(command);
    expect(commandName(command)).toBe(name);
    expect(commandClass(command)).toBe('session');
    expect(() => buildCommand(command, labradorSwitchBody(true))).not.toThrow();
    expect(schema.owner_supplied_commands.request_bodies[`${command}`]).toBe('01, on u8');
    expect(Object.keys(schema.commands)).not.toContain(String(command));
  });
});

describe('clock bodies of the specification', () => {
  it('writes [unix u32][ticks u32] with the ticks in the low 16 bits', () => {
    expect(toHex(clockSetDeprecatedBody(1_000_000_000_999))).toBe('00ca9a3b' + 'df7f0000');
  });

  it('writes [01][unix u32][ticks u16]', () => {
    expect(toHex(clockSetRev2Body(1_000_000_000_999))).toBe('01' + '00ca9a3b' + 'df7f');
  });
});
