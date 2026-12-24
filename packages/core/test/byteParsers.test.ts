import { deflateSync } from 'fflate';
import { sha256 } from '@noble/hashes/sha2.js';
import { describe, expect, it } from 'vitest';
import { unpackSamples } from '../src/ecg';
import { SignalFormatError, packImu, packOptical, unpackImu, unpackOptical } from '../src/signals';
import type { ImuSecond, OpticalSecond } from '../src/signals';
import { ChunkIntegrityError, decodeChunk, encodeChunk } from '../src/store/chunkCodec';

const IMU: ImuSecond = {
  deviceId: 1,
  t: 1000,
  rateHz: 3,
  accel: [[1, -2, 32767], [4, 5, -32768], [7, 8, 9]],
  gyro: [[-1, 2], [3, -4], [5, 6]],
};

const BLOCK = { sourceA: 1, driveA: 0x1234, detectorA: 2, sourceB: 3, driveB: 0xfedc, detectorB: 4 };
const OPTICAL: OpticalSecond = {
  deviceId: 1,
  t: 1000,
  layout: 20,
  rateHz: 25,
  blocks: [
    { ...BLOCK, slotA: [1, -2, 2147483647], slotB: [-2147483648] },
    { ...BLOCK, slotA: [], slotB: [7, 8] },
  ],
};

function inView(bytes: Uint8Array): Uint8Array {
  const wide = new Uint8Array(bytes.length + 9).fill(0xee);
  wide.set(bytes, 5);
  return wide.subarray(5, 5 + bytes.length);
}

describe('stored motion', () => {
  const packed = packImu(IMU);

  it('comes back the same, also from a view into a larger buffer', () => {
    expect(unpackImu(1, 1000, packed)).toEqual(IMU);
    expect(unpackImu(1, 1000, inView(packed))).toEqual(IMU);
  });

  it('is refused at every other length', () => {
    for (let length = 0; length < packed.length; length++) expect(() => unpackImu(1, 1000, inView(packed.subarray(0, length))), String(length)).toThrow(SignalFormatError);
    expect(() => unpackImu(1, 1000, Uint8Array.of(...packed, 0))).toThrow(SignalFormatError);
  });
});

describe('stored optical seconds', () => {
  const packed = packOptical(OPTICAL);

  it('come back the same, also from a view into a larger buffer', () => {
    expect(unpackOptical(1, 1000, packed)).toEqual(OPTICAL);
    expect(unpackOptical(1, 1000, inView(packed))).toEqual(OPTICAL);
  });

  it('are refused when cut short anywhere', () => {
    for (let length = 0; length < packed.length; length++) expect(() => unpackOptical(1, 1000, inView(packed.subarray(0, length))), String(length)).toThrow(SignalFormatError);
  });
});

describe('stored ECG samples', () => {
  it('ignore a last half sample and stay inside their view', () => {
    const data = Uint8Array.of(0x01, 0x00, 0xff, 0xff, 0x7f);
    expect(unpackSamples(inView(data))).toEqual([1, -1]);
    expect(unpackSamples(data.subarray(0, 1))).toEqual([]);
    expect(unpackSamples(new Uint8Array(0))).toEqual([]);
  });
});

describe('raw chunks', () => {
  const frames = [Uint8Array.of(1, 2, 3), new Uint8Array(0), Uint8Array.of(4)];

  function reading(raw: Uint8Array): () => Uint8Array[] {
    return () => decodeChunk(deflateSync(raw), sha256(raw));
  }

  it('hand out frames that do not share memory', () => {
    const { blob, sha256: hash } = encodeChunk(frames);
    const decoded = decodeChunk(blob, hash);
    expect(decoded).toEqual(frames);
    decoded[0]?.fill(9);
    expect(decoded[2]).toEqual(Uint8Array.of(4));
  });

  it('report a cut length prefix and a length past the end, although the checksum fits', () => {
    expect(reading(Uint8Array.of(1, 0, 0))).toThrow(new ChunkIntegrityError('Raw chunk is corrupted: truncated length prefix'));
    expect(reading(Uint8Array.of(2, 0, 0, 0, 9))).toThrow(new ChunkIntegrityError('Raw chunk is corrupted: truncated frame'));
    expect(reading(Uint8Array.of(0xff, 0xff, 0xff, 0xff, 9))).toThrow(new ChunkIntegrityError('Raw chunk is corrupted: truncated frame'));
  });
});
