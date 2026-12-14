import { describe, expect, it } from 'vitest';
import type { HelloInfo } from '../src/index';
import { Command, HELLO_LOCK_BIT, HELLO_LOCK_UNINIT_BIT, decodeFrame, encodeHelloBody, formatSigprocVersion, wrapFrame } from '../src/index';
import schema from '../src/schema/whoop5_protocol.json';

const FRAME_BODY_OFFSET = 13;

/** Every byte is written by hand at its literal offset; nothing here goes through the schema or the encoder. */
function rawBody(length: 107 | 111, revision: number, lockFlags = 0): Uint8Array {
  const b = new Uint8Array(length);
  b[0] = revision;
  b.set([0xf7, 0x02, 0x00, 0x00], 1);
  b[5] = 0x01;
  b.set([0x00, 0xd2, 0x49, 0x6b], 6);
  b.set([0x54, 0x45, 0x53, 0x54, 0x31, 0x32, 0x33, 0x34, 0x00, 0x00, 0x00], 14);
  b.set([0x01, 0x02, 0x03, 0x04], 79);
  b.set([0x78, 0x56, 0x34, 0x12], 87);
  b.set([50, 43, 2], 91);
  b.set([0x07, 0x00, 0x00, 0x00], 94);
  b.set([12, 1, 6], 98);
  b[101] = 0x01;
  b[102] = 0x01;
  if (length === 111) {
    b[103] = lockFlags;
    b.set([0x87, 0xd6, 0x12, 0x00], 107);
  }
  return b;
}

function helloOf(body: Uint8Array): HelloInfo {
  const head = Uint8Array.of(36, 9, Command.GET_HELLO, 8, 1);
  const frame = wrapFrame(Uint8Array.of(...head, ...body));
  expect(Array.from(frame.subarray(FRAME_BODY_OFFSET, FRAME_BODY_OFFSET + body.length))).toEqual(Array.from(body));
  const packet = decodeFrame(frame);
  if (packet.kind !== 'commandResponse' || packet.hello === undefined) throw new Error('no hello decoded');
  return packet.hello;
}

function withByte(body: Uint8Array, offset: number, value: number): Uint8Array {
  const out = body.slice();
  out[offset] = value;
  return out;
}

const COMMON = {
  batteryPercent: 75.9,
  unixS: 1_800_000_000,
  firmware: { major: 50, minor: 43, patch: 2, build: 7 },
  charging: true,
  hwVersion: [1, 2, 3, 4],
  pcbaId: 0x12345678,
  sigprocVersion: { major: 12, minor: 1, patch: 6 },
  hrBroadcast: true,
  onWrist: true,
};

describe('GET_HELLO on raw bytes', () => {
  it('reads every field of a revision-1 body (107 bytes) and says nothing about the lock', () => {
    const hello = helloOf(rawBody(107, 1));
    expect(hello).toEqual({ revision: 1, ...COMMON });
    expect('locked' in hello || 'lockUninitialized' in hello || 'certRemainingS' in hello).toBe(false);
  });

  it('reads a locked revision-3 body (0x40)', () => {
    expect(helloOf(rawBody(111, 3, 0x40))).toEqual({ revision: 3, ...COMMON, locked: true, lockUninitialized: false, certRemainingS: 1_234_567 });
  });

  it('reads an unlocked revision-3 body (0x00)', () => {
    expect(helloOf(rawBody(111, 3, 0x00))).toEqual({ revision: 3, ...COMMON, locked: false, lockUninitialized: false, certRemainingS: 1_234_567 });
  });

  it.each([0x80, 0x40 | 0x80])('says neither locked nor unlocked when the lock state is not initialised (flags %i)', (flags) => {
    const hello = helloOf(rawBody(111, 3, flags));
    expect(hello).toEqual({ revision: 3, ...COMMON, lockUninitialized: true, certRemainingS: 1_234_567 });
    expect('locked' in hello).toBe(false);
  });

  it('ignores the other bits of the lock byte', () => {
    expect(helloOf(rawBody(111, 3, 0x3f))).toMatchObject({ locked: false, lockUninitialized: false });
  });

  it.each([
    ['charging', 5],
    ['hrBroadcast', 101],
    ['onWrist', 102],
  ] as const)('reads %s from body byte %i alone', (field, offset) => {
    const zero = new Uint8Array(107);
    zero[0] = 1;
    expect(helloOf(zero)).toMatchObject({ charging: false, hrBroadcast: false, onWrist: false });
    const one = helloOf(withByte(zero, offset, 1));
    expect(one).toMatchObject({ charging: false, hrBroadcast: false, onWrist: false, [field]: true });
  });

  it('treats any non-zero charging or broadcast byte as on, but leaves an unknown wrist value out', () => {
    const body = withByte(withByte(withByte(rawBody(107, 1), 5, 2), 101, 3), 102, 2);
    const hello = helloOf(body);
    expect(hello).toMatchObject({ charging: true, hrBroadcast: true });
    expect('onWrist' in hello).toBe(false);
  });

  it('leaves out what a shorter body does not hold', () => {
    const hello = helloOf(rawBody(107, 1).slice(0, 99));
    expect(hello).toMatchObject({ charging: true, pcbaId: 0x12345678, hwVersion: [1, 2, 3, 4] });
    for (const field of ['sigprocVersion', 'hrBroadcast', 'onWrist']) expect(field in hello).toBe(false);
  });

  it('never puts the serial number in the decoded hello', () => {
    expect(JSON.stringify(helloOf(rawBody(111, 3)))).not.toContain('TEST1234');
    expect(schema.responses.GET_HELLO.fields.find((field) => field.name === 'serial')).toMatchObject({ offset: 14, length: 11, type: 'ascii', evidence: ['owner'] });
  });
});

describe('encodeHelloBody', () => {
  const input = {
    batteryPercent: 75.9,
    unixS: 1_800_000_000,
    firmware: { major: 50, minor: 43, patch: 2, build: 7 },
    charging: true,
    hwVersion: [1, 2, 3, 4],
    pcbaId: 0x12345678,
    sigprocVersion: { major: 12, minor: 1, patch: 6 },
    hrBroadcast: true,
    onWrist: true,
  } as const;
  const withoutSerial = (body: Uint8Array): number[] => Array.from(body).fill(0, 14, 25);

  it('writes the hand-made bytes for both revisions', () => {
    expect(Array.from(encodeHelloBody(input))).toEqual(withoutSerial(rawBody(107, 1)));
    expect(Array.from(encodeHelloBody({ ...input, locked: true, certRemainingS: 1_234_567 }))).toEqual(withoutSerial(rawBody(111, 3, 0x40)));
  });

  it('sets the lock bits on their own and together', () => {
    expect([HELLO_LOCK_BIT, HELLO_LOCK_UNINIT_BIT]).toEqual([0x40, 0x80]);
    const flags = (lock: { locked?: boolean; lockUninitialized?: boolean }): number | undefined => encodeHelloBody({ ...input, ...lock })[103];
    expect(encodeHelloBody({ ...input, lockUninitialized: true })).toHaveLength(111);
    expect(flags({ lockUninitialized: true })).toBe(0x80);
    expect(flags({ locked: true, lockUninitialized: true })).toBe(0xc0);
    expect(flags({ locked: false, lockUninitialized: false })).toBe(0);
  });
});

describe('formatSigprocVersion', () => {
  it('joins the parts with dots', () => {
    expect(formatSigprocVersion({ major: 12, minor: 0, patch: 6 })).toBe('12.0.6');
  });
});
