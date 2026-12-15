import { strToU8, unzipSync } from 'fflate';
import { constants, deflateRawSync } from 'zlib';

import { fileChecksummer, splitSegment, zipEntryDeflater, type ZipCodecModule } from '@/data/zipCodec';
import { ZIP_CHUNK_BYTES, crc32, jsEntryDeflater, zipStream, type ByteReader, type EntryDeflater } from '@/data/zipStream';

function pseudoRandomBytes(length: number, seed: number): Uint8Array {
  const out = new Uint8Array(length);
  let state = seed;
  for (let i = 0; i < length; i++) {
    state = (state * 1_103_515_245 + 12_345) >>> 0;
    out[i] = state >>> 24;
  }
  return out;
}

function concat(chunks: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function reader(bytes: Uint8Array, reads: number[]): () => ByteReader {
  return () => {
    let offset = 0;
    return {
      read: async (length) => {
        reads.push(length);
        const chunk = bytes.slice(offset, offset + length);
        offset += chunk.length;
        return chunk;
      },
      close: () => undefined,
    };
  };
}

/** What the Swift and Kotlin code return: the continued CRC, then a level 1 raw deflate segment ended by a sync flush. */
function zlibSegment(raw: Uint8Array, crc: number): Uint8Array {
  const head = new Uint8Array(4);
  new DataView(head.buffer).setUint32(0, crc32(crc, raw), true);
  return concat([head, new Uint8Array(deflateRawSync(raw, { level: 1, finishFlush: constants.Z_SYNC_FLUSH }))]);
}

function zlibModule(calls: Uint8Array[], sums: Record<string, Uint8Array> = {}): ZipCodecModule {
  return {
    deflateSegment: async (raw, crc) => {
      calls.push(raw);
      return zlibSegment(raw, crc);
    },
    fileChecksum: async (uri) => {
      const bytes = sums[uri];
      if (bytes === undefined) throw new Error('no such file');
      return [crc32(0, bytes), bytes.length];
    },
  };
}

const CSV_PARTS = ['t,hr\r\n', ...Array.from({ length: 12 }, (_, page) => Array.from({ length: 5_000 }, (_, i) => `${page * 5_000 + i},${60 + (i % 40)}\r\n`).join(''))];

async function exportWith(deflater: EntryDeflater): Promise<Record<string, Uint8Array>> {
  const chunks: Uint8Array[] = [];
  const zip = zipStream(
    async (chunk) => {
      chunks.push(chunk.slice());
    },
    new Date(2027, 0, 2, 3, 4, 6),
    deflater,
  );
  await zip.addDeflated('samples_1hz.csv', async (onPart) => {
    for (const part of CSV_PARTS) await onPart(strToU8(part));
  });
  await zip.addDeflated('empty.csv', async () => undefined);
  await zip.addDeflated('big.bin', (onPart) => onPart(pseudoRandomBytes(ZIP_CHUNK_BYTES + 17, 5)));
  await zip.addDeflated('notes/é.json', (onPart) => onPart(strToU8('{"a":1}')));
  await zip.finish();
  return unzipSync(concat(chunks));
}

describe('zipEntryDeflater', () => {
  it('writes entries that unzip to the same bytes as the JavaScript deflater', async () => {
    const calls: Uint8Array[] = [];
    const native = await exportWith(zipEntryDeflater(zlibModule(calls)));
    const js = await exportWith(jsEntryDeflater);
    expect(Object.keys(native).sort()).toEqual(['big.bin', 'empty.csv', 'notes/é.json', 'samples_1hz.csv']);
    expect(native).toEqual(js);
    expect(native['samples_1hz.csv']).toEqual(strToU8(CSV_PARTS.join('')));
    expect(native['empty.csv']).toEqual(new Uint8Array(0));
    expect(calls.length).toBeGreaterThan(CSV_PARTS.length);
    expect(Math.max(...calls.map((call) => call.length))).toBeLessThanOrEqual(ZIP_CHUNK_BYTES);
    expect(calls.every((call) => call.byteOffset === 0 && call.byteLength === call.buffer.byteLength)).toBe(true);
  });

  it('checks the phone once and then keeps using it', async () => {
    const calls: Uint8Array[] = [];
    const deflater = zipEntryDeflater(zlibModule(calls));
    await exportWith(deflater);
    const afterFirst = calls.length;
    await exportWith(deflater);
    expect(calls.length - afterFirst).toBe(afterFirst - 2);
  });

  it.each<[string, ZipCodecModule]>([
    ['a wrong CRC', { deflateSegment: async (raw, crc) => zlibSegment(raw, crc + 1), fileChecksum: async () => [0, 0] }],
    ['a final block', { deflateSegment: async (raw, crc) => concat([zlibSegment(raw, crc).subarray(0, 4), deflateRawSync(raw)]), fileChecksum: async () => [0, 0] }],
    ['an error', { deflateSegment: async () => Promise.reject(new Error('no zlib')), fileChecksum: async () => [0, 0] }],
    ['an app without the function', { fileChecksum: async () => [0, 0] } as unknown as ZipCodecModule],
  ])('falls back to JavaScript after %s', async (_, module) => {
    expect(await exportWith(zipEntryDeflater(module))).toEqual(await exportWith(jsEntryDeflater));
  });

  it('works without the native module', async () => {
    expect(await exportWith(zipEntryDeflater(null))).toEqual(await exportWith(jsEntryDeflater));
  });

  it('reads the CRC as an unsigned little-endian number', () => {
    expect(splitSegment(new Uint8Array([0x26, 0x39, 0xf4, 0xcb, 0x03, 0x00]))).toEqual({ crc: 0xcbf4_3926, blob: new Uint8Array([0x03, 0x00]) });
    expect(splitSegment(new Uint8Array([1, 2, 3, 4]))).toBeNull();
    expect(splitSegment('nope')).toBeNull();
  });
});

describe('fileChecksummer', () => {
  const probeBytes = pseudoRandomBytes(4_099, 9);
  const probe = () => ({ uri: 'file:///probe', bytes: probeBytes });

  it('stores a file with one read when the phone sums it', async () => {
    const database = pseudoRandomBytes(3 * ZIP_CHUNK_BYTES + 5, 11);
    const checksum = fileChecksummer(zlibModule([], { 'file:///probe': probeBytes, 'file:///db': database }));
    const reads: number[] = [];
    const chunks: Uint8Array[] = [];
    const zip = zipStream(async (chunk) => {
      chunks.push(chunk.slice());
    });
    await zip.addStored('openhoop.db', reader(database, reads), () => checksum('file:///db', probe));
    await zip.finish();
    expect(unzipSync(concat(chunks))['openhoop.db']).toEqual(database);
    expect(reads).toHaveLength(5);
  });

  it('reads the file twice in JavaScript when the phone sums the probe wrong', async () => {
    const database = pseudoRandomBytes(ZIP_CHUNK_BYTES + 5, 12);
    const checksum = fileChecksummer(zlibModule([], { 'file:///probe': probeBytes.subarray(1), 'file:///db': database }));
    expect(await checksum('file:///db', probe)).toBeNull();
    const reads: number[] = [];
    const chunks: Uint8Array[] = [];
    const zip = zipStream(async (chunk) => {
      chunks.push(chunk.slice());
    });
    await zip.addStored('openhoop.db', reader(database, reads), () => checksum('file:///db', probe));
    await zip.finish();
    expect(unzipSync(concat(chunks))['openhoop.db']).toEqual(database);
    expect(reads).toHaveLength(6);
  });

  it('stops when the file changes while it is copied', async () => {
    const before = pseudoRandomBytes(1_000, 1);
    let calls = 0;
    const module: ZipCodecModule = {
      deflateSegment: async () => new Uint8Array(0),
      fileChecksum: async (uri) => (uri === 'file:///probe' ? [crc32(0, probeBytes), probeBytes.length] : [crc32(0, before) + (calls++ === 0 ? 0 : 1), before.length]),
    };
    const checksum = fileChecksummer(module);
    const zip = zipStream(async () => undefined);
    await expect(zip.addStored('openhoop.db', reader(before, []), () => checksum('file:///db', probe))).rejects.toThrow('changed');
  });

  it('rejects answers that are not a checksum', async () => {
    for (const answer of [[-1, 4], [1.5, 4], [1, -2], [1], 'x', [2 ** 32, 1]]) {
      const module: ZipCodecModule = { deflateSegment: async () => new Uint8Array(0), fileChecksum: async (uri) => (uri === 'file:///probe' ? [crc32(0, probeBytes), probeBytes.length] : answer) };
      expect(await fileChecksummer(module)('file:///db', probe)).toBeNull();
    }
    expect(await fileChecksummer(null)('file:///db', probe)).toBeNull();
  });
});
