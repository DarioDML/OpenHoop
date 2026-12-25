import { sha256 } from '@noble/hashes/sha2.js';
import { deflateSync, inflateSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import { ChunkIntegrityError, decodeChunk, encodeChunk, setChunkInflater } from '../src/index';

const FRAMES = [Uint8Array.of(1, 2, 3, 4), new Uint8Array(120).fill(42)];
const { blob, sha256: hash } = encodeChunk(FRAMES);

function messageOf(work: () => unknown): string {
  try {
    work();
  } catch (error) {
    if (error instanceof ChunkIntegrityError) return error.message;
    throw error;
  }
  return 'no error';
}

describe('setChunkInflater', () => {
  afterEach(() => setChunkInflater(null));

  it('takes the frames from the inflater when its hash is the stored one', () => {
    let calls = 0;
    setChunkInflater((b) => {
      calls++;
      const raw = inflateSync(b);
      return { raw, sha256: sha256(raw) };
    });
    expect(decodeChunk(blob, hash)).toEqual(FRAMES);
    expect(calls).toBe(1);
  });

  it.each([
    ['gives up', () => null],
    ['gives other bytes', () => ({ raw: Uint8Array.of(9), sha256: sha256(Uint8Array.of(9)) })],
  ])('decodes in JavaScript when the inflater %s', (_, inflater) => {
    setChunkInflater(inflater);
    expect(decodeChunk(blob, hash)).toEqual(FRAMES);
  });

  it('reports every fault in the words JavaScript has for it', () => {
    const wrongHash = hash.slice();
    wrongHash[0] = (wrongHash[0] ?? 0) ^ 1;
    const badFrames = Uint8Array.of(9, 0, 0, 0, 1);
    const faults: (() => unknown)[] = [
      () => decodeChunk(blob, wrongHash),
      () => decodeChunk(blob.subarray(0, blob.length - 3), hash),
      () => decodeChunk(Uint8Array.of(7, 7, 7), hash),
      () => decodeChunk(deflateSync(badFrames), sha256(badFrames)),
    ];
    const before = faults.map(messageOf);
    expect(new Set(before).size).toBeGreaterThan(2);
    setChunkInflater((b) => {
      try {
        const raw = inflateSync(b);
        return { raw, sha256: sha256(raw) };
      } catch {
        return null;
      }
    });
    expect(faults.map(messageOf)).toEqual(before);
  });
});
