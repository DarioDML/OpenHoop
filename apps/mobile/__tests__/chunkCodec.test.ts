jest.mock('@noble/hashes/sha2.js', () => jest.requireActual('./support/nodeSha256'));

import { deflateSync, inflateSync } from 'fflate';
import { ChunkBuilder, compressChunk, decodeChunk, encodeChunk } from '@openhoop/core';

import { chunkCompressor, chunkInflater, splitCompressed, type ChunkCodecModule } from '@/data/chunkCodec';

function joined(sha256: Uint8Array, blob: Uint8Array): Uint8Array {
  const out = new Uint8Array(sha256.length + blob.length);
  out.set(sha256);
  out.set(blob, sha256.length);
  return out;
}

function workingModule(calls: Uint8Array[]): ChunkCodecModule {
  return {
    compress: async (raw) => {
      calls.push(raw);
      return joined(compressChunk(raw).sha256, deflateSync(raw, { level: 1 }));
    },
  };
}

const FRAMES = [new Uint8Array([1, 2, 3, 4]), new Uint8Array(120).fill(42)];

function rawOf(frames: Uint8Array[]): Uint8Array {
  const builder = new ChunkBuilder();
  for (const frame of frames) builder.add(frame);
  return builder.raw();
}

describe('chunkCompressor', () => {
  it('uses the native codec once it matches the JavaScript one', async () => {
    const calls: Uint8Array[] = [];
    const compress = chunkCompressor(workingModule(calls));
    const raw = rawOf(FRAMES);
    const out = await compress(raw);
    expect(calls).toHaveLength(2);
    expect(out.sha256).toEqual(encodeChunk(FRAMES).sha256);
    expect(decodeChunk(out.blob, out.sha256)).toEqual(FRAMES);
    await compress(raw);
    expect(calls).toHaveLength(3);
  });

  it('falls back to JavaScript when the native hash is wrong', async () => {
    const module: ChunkCodecModule = { compress: async (raw) => joined(new Uint8Array(32), deflateSync(raw)) };
    const raw = rawOf(FRAMES);
    expect(await chunkCompressor(module)(raw)).toEqual(compressChunk(raw));
  });

  it('falls back to JavaScript when the native blob does not inflate to the input', async () => {
    const module: ChunkCodecModule = { compress: async (raw) => joined(compressChunk(raw).sha256, Uint8Array.of(1, 2, 3)) };
    const raw = rawOf(FRAMES);
    expect(await chunkCompressor(module)(raw)).toEqual(compressChunk(raw));
  });

  it('falls back to JavaScript for a chunk the native codec throws on', async () => {
    const calls: Uint8Array[] = [];
    const working = workingModule(calls);
    let fail = false;
    const module: ChunkCodecModule = {
      compress: (raw) => (fail ? Promise.reject(new Error('native failure')) : working.compress(raw)),
    };
    const compress = chunkCompressor(module);
    const raw = rawOf(FRAMES);
    await compress(raw);
    fail = true;
    expect(await compress(raw)).toEqual(compressChunk(raw));
  });

  it('encodes in JavaScript without a native module', async () => {
    const raw = rawOf(FRAMES);
    expect(await chunkCompressor(null)(raw)).toEqual(compressChunk(raw));
  });
});

function moduleWith(decompress: ChunkCodecModule['decompress']): ChunkCodecModule {
  return { ...workingModule([]), decompress };
}

describe('chunkInflater', () => {
  const raw = rawOf(FRAMES);
  const { blob, sha256 } = compressChunk(raw);
  const honest = (b: Uint8Array): Uint8Array => {
    const out = inflateSync(b);
    return joined(compressChunk(out).sha256, out);
  };

  it('uses the native codec once it matches the JavaScript one', () => {
    let calls = 0;
    const inflate = chunkInflater(moduleWith((b) => (calls++, honest(b))));
    expect(inflate(blob)).toEqual({ raw, sha256 });
    expect(calls).toBe(2);
    inflate(blob);
    expect(calls).toBe(3);
  });

  it.each([
    ['there is no native module', null],
    ['the module cannot inflate', workingModule([])],
    ['the native hash is wrong', moduleWith((b) => joined(new Uint8Array(32), inflateSync(b)))],
    ['the native bytes are wrong', moduleWith((b) => honest(b).fill(1, 40))],
    ['the native codec throws', moduleWith(() => { throw new Error('native failure'); })],
  ])('leaves it to JavaScript when %s', (_, module) => {
    expect(chunkInflater(module)(blob)).toBeNull();
  });
});

describe('splitCompressed', () => {
  it('splits the hash from the blob and refuses anything else', () => {
    const sha = new Uint8Array(32).fill(5);
    expect(splitCompressed(joined(sha, Uint8Array.of(9)))).toEqual({ sha256: sha, blob: Uint8Array.of(9) });
    expect(splitCompressed(sha)).toBeNull();
    expect(splitCompressed([1, 2, 3])).toBeNull();
    expect(splitCompressed(null)).toBeNull();
  });
});
