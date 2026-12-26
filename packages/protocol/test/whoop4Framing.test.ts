import { describe, expect, it } from 'vitest';
import { FrameError, Whoop4Reassembler, concat, crc8, fromHex, toHex, validateWhoop4Frame, wrapWhoop4Frame } from '../src/index';

// Made-up bytes. The checksums were worked out with Python's zlib and a bitwise CRC8, not with the code under test.
const REPLY = fromHex('aa0800a824011a009977fbbf');
const WITH_MARKERS_INSIDE = fromHex('aa0c00fc2f0718aa0800aa01c6da9ab3');
const UNPADDED = fromHex('aa0900bd3002030405c2084adb');

function damaged(frame: Uint8Array, at: number): Uint8Array {
  const copy = frame.slice();
  copy[at] = (copy[at] ?? 0) ^ 0x01;
  return copy;
}

function hexOf(frames: readonly Uint8Array[]): string[] {
  return frames.map(toHex);
}

describe('crc8', () => {
  it('matches the published check value of the polynomial 0x07', () => {
    expect(crc8(Uint8Array.from('123456789', (c) => c.charCodeAt(0)))).toBe(0xf4);
    expect(crc8(new Uint8Array(0))).toBe(0);
  });
});

describe('wrapWhoop4Frame', () => {
  it('pads the contents to a multiple of 4 and adds both checksums', () => {
    expect(toHex(wrapWhoop4Frame(fromHex('24011a')))).toBe(toHex(REPLY));
    expect(toHex(wrapWhoop4Frame(fromHex('2f0718aa0800aa01')))).toBe(toHex(WITH_MARKERS_INSIDE));
  });

  it('refuses contents without a packet type, sequence and number, or too long for one frame', () => {
    expect(() => wrapWhoop4Frame(new Uint8Array(2))).toThrow(FrameError);
    expect(() => wrapWhoop4Frame(new Uint8Array(4089))).toThrow(FrameError);
    expect(wrapWhoop4Frame(new Uint8Array(4088))).toHaveLength(4096);
  });
});

describe('validateWhoop4Frame', () => {
  it('accepts whole frames, padded or not', () => {
    for (const frame of [REPLY, WITH_MARKERS_INSIDE, UNPADDED]) expect(() => validateWhoop4Frame(frame)).not.toThrow();
  });

  it.each([
    ['too short', REPLY.subarray(0, 8)],
    ['start marker', damaged(REPLY, 0)],
    ['header CRC8', damaged(REPLY, 1)],
    ['header CRC8', damaged(REPLY, 3)],
    ['length mismatch', concat(REPLY, Uint8Array.of(0))],
    ['CRC32', damaged(REPLY, 6)],
    ['CRC32', damaged(REPLY, 11)],
  ])('names what is wrong: %s', (message, raw) => {
    expect(() => validateWhoop4Frame(raw)).toThrow(FrameError);
    expect(() => validateWhoop4Frame(raw)).toThrow(message);
  });

  it('refuses a 5.0 frame', () => {
    expect(() => validateWhoop4Frame(fromHex('aa0108000001e67123019101363e5c8d'))).toThrow(FrameError);
  });
});

describe('Whoop4Reassembler', () => {
  const stream = concat(REPLY, WITH_MARKERS_INSIDE, UNPADDED);
  const whole = hexOf([REPLY, WITH_MARKERS_INSIDE, UNPADDED]);

  it('finds the same frames however the notifications are cut', () => {
    for (let size = 1; size <= stream.length; size++) {
      const reassembler = new Whoop4Reassembler();
      const found: Uint8Array[] = [];
      for (let at = 0; at < stream.length; at += size) found.push(...reassembler.feed(stream.subarray(at, at + size)));
      expect(hexOf(found), `pieces of ${size}`).toEqual(whole);
      expect(reassembler.discardedBytes).toBe(0);
      expect(reassembler.checksumFailures).toBe(0);
    }
  });

  it('skips bytes that belong to no frame and counts them', () => {
    const reassembler = new Whoop4Reassembler();
    expect(hexOf(reassembler.feed(concat(fromHex('0102aa03'), REPLY)))).toEqual([toHex(REPLY)]);
    expect(reassembler.discardedBytes).toBe(4);
    expect(reassembler.checksumFailures).toBe(0);
  });

  it('does not wait for the bytes a damaged length promises', () => {
    const reassembler = new Whoop4Reassembler();
    expect(hexOf(reassembler.feed(concat(damaged(REPLY, 2), WITH_MARKERS_INSIDE)))).toEqual([toHex(WITH_MARKERS_INSIDE)]);
  });

  it('does not wait for a frame longer than 4096 bytes, even when its header checks out', () => {
    const size = Uint8Array.of(0xfd, 0x0f);
    const reassembler = new Whoop4Reassembler();
    const tooLong = concat(Uint8Array.of(0xaa), size, Uint8Array.of(crc8(size)));
    expect(hexOf(reassembler.feed(concat(tooLong, REPLY)))).toEqual([toHex(REPLY)]);
  });

  it('drops a frame whose contents fail the CRC32, counts it and keeps the next one', () => {
    const reassembler = new Whoop4Reassembler();
    expect(hexOf(reassembler.feed(concat(damaged(REPLY, 6), WITH_MARKERS_INSIDE)))).toEqual([toHex(WITH_MARKERS_INSIDE)]);
    expect(reassembler.checksumFailures).toBe(1);
    expect(reassembler.discardedBytes).toBe(REPLY.length);
  });

  it('hands out frames that later notifications do not change', () => {
    const reassembler = new Whoop4Reassembler();
    const chunk = REPLY.slice();
    const [frame] = reassembler.feed(chunk);
    chunk.fill(0);
    reassembler.feed(WITH_MARKERS_INSIDE);
    expect(frame === undefined ? null : toHex(frame)).toBe(toHex(REPLY));
  });
});
