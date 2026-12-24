import { Unzip, UnzipInflate, strFromU8, strToU8, unzipSync } from 'fflate';

import { extractDatabase } from '@/data/backup/source';
import { ZIP_CHUNK_BYTES, crc32, zipStream, type ByteReader } from '@/data/zipStream';

function pseudoRandomBytes(length: number, seed: number): Uint8Array {
  const out = new Uint8Array(length);
  let state = seed;
  for (let i = 0; i < length; i++) {
    state = (state * 1_103_515_245 + 12_345) >>> 0;
    out[i] = state >>> 24;
  }
  return out;
}

/** Bytes that a reader searching for the end of an entry would take for a zip record. */
function withZipSignatures(bytes: Uint8Array): Uint8Array {
  const out = bytes.slice();
  const signatures = [
    [0x50, 0x4b, 0x07, 0x08],
    [0x50, 0x4b, 0x01, 0x02],
    [0x50, 0x4b, 0x03, 0x04],
  ];
  signatures.forEach((signature, i) => out.set(signature, 1_000 + i * 700_000));
  return out;
}

function fileReader(bytes: Uint8Array, reads: number[]): () => ByteReader {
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

function concat(chunks: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

async function restore(zip: Uint8Array): Promise<Uint8Array | null> {
  let offset = 0;
  const out: Uint8Array[] = [];
  const found = await extractDatabase(
    {
      read: async (length) => {
        const chunk = zip.slice(offset, offset + length);
        offset += chunk.length;
        return chunk;
      },
    },
    {
      write: async (bytes) => {
        out.push(bytes.slice());
      },
    },
  );
  return found ? concat(out) : null;
}

describe('zipStream', () => {
  it('computes the standard CRC-32', () => {
    expect(crc32(0, strToU8('123456789'))).toBe(0xcbf4_3926);
    expect(crc32(crc32(0, strToU8('1234')), strToU8('56789'))).toBe(0xcbf4_3926);
    expect(crc32(0, new Uint8Array(0))).toBe(0);
  });

  it('writes a large export in small pieces that unzip to the same files', async () => {
    const database = withZipSignatures(pseudoRandomBytes(5 * ZIP_CHUNK_BYTES + 123, 7));
    const kept = pseudoRandomBytes(3 * ZIP_CHUNK_BYTES + 5, 11);
    const csvParts = ['t,hr\r\n', ...Array.from({ length: 40 }, (_, page) => Array.from({ length: 5_000 }, (_, i) => `${page * 5_000 + i},${60 + (i % 40)}\r\n`).join(''))];
    const chunks: Uint8Array[] = [];
    const reads: number[] = [];
    const zip = zipStream(async (chunk) => {
      chunks.push(chunk.slice());
    });

    await zip.addDeflated('samples_1hz.csv', async (onPart) => {
      for (const part of csvParts) await onPart(strToU8(part));
    });
    await zip.addStored('kept/old.db', fileReader(kept, reads));
    await zip.addDeflated('empty.csv', async () => undefined);
    await zip.addDeflated('notes/é.json', (onPart) => onPart(strToU8('{"a":1}')));
    await zip.addStored('openhoop.db', fileReader(database, reads));
    await zip.finish();

    const bytes = concat(chunks);
    const files = unzipSync(bytes);
    expect(Object.keys(files).sort()).toEqual(['empty.csv', 'kept/old.db', 'notes/é.json', 'openhoop.db', 'samples_1hz.csv']);
    expect(files['samples_1hz.csv']).toEqual(strToU8(csvParts.join('')));
    expect(files['kept/old.db']).toEqual(kept);
    expect(files['empty.csv']).toEqual(new Uint8Array(0));
    expect(files['openhoop.db']).toEqual(database);
    expect(Math.max(...chunks.map((chunk) => chunk.length))).toBeLessThanOrEqual(ZIP_CHUNK_BYTES);
    expect(new Set(reads)).toEqual(new Set([ZIP_CHUNK_BYTES]));
    expect(await restore(bytes)).toEqual(database);
  });

  it('gives every entry its size up front, with no trailing descriptor', async () => {
    const chunks: Uint8Array[] = [];
    const zip = zipStream(async (chunk) => {
      chunks.push(chunk.slice());
    });
    await zip.addDeflated('a.csv', (onPart) => onPart(strToU8('x,y\r\n1,2\r\n')));
    await zip.addStored('openhoop.db', fileReader(strToU8('SQLite format 3\u0000'), []));
    await zip.finish();
    const view = new DataView(concat(chunks).buffer);
    const flags = view.getUint16(6, true);
    expect(flags & 0x0008).toBe(0);
    expect(view.getUint32(18, true)).toBeGreaterThan(0);
    expect(view.getUint32(22, true)).toBe(10);
  });

  it('writes entries and positions beyond 4 GiB in zip64 fields that the restore of the app reads', async () => {
    const GIB = 1024 ** 3;
    const size = 4 * GIB + 5;
    const block = new Uint8Array(ZIP_CHUNK_BYTES).fill(1);
    const reader = (): ByteReader => {
      let left = size;
      return {
        read: async (length) => {
          const chunk = block.subarray(0, Math.min(length, left));
          left -= chunk.length;
          return chunk;
        },
        close: () => undefined,
      };
    };
    const seen: { name: string; size: number | undefined; bytes: number; ended: boolean }[] = [];
    const restore = new Unzip();
    restore.register(UnzipInflate);
    restore.onfile = (file) => {
      const entry = { name: file.name, size: file.originalSize, bytes: 0, ended: false };
      seen.push(entry);
      file.ondata = (error, chunk, final) => {
        if (error !== null) throw error;
        entry.bytes += chunk.length;
        entry.ended = final;
      };
      file.start();
    };
    let tail = new Uint8Array(0);
    let total = 0;
    const zip = zipStream(async (chunk) => {
      total += chunk.length;
      tail = chunk.slice();
      restore.push(chunk, false);
    });
    await zip.addDeflated('first.csv', (onPart) => onPart(strToU8('a,b\r\n')));
    await zip.addStored('large.db', reader, async () => ({ crc: 0x1234_5678, size }));
    await zip.addDeflated('last.csv', (onPart) => onPart(strToU8('c,d\r\n')));
    await zip.finish();

    expect(seen).toEqual([
      { name: 'first.csv', size: 5, bytes: 5, ended: true },
      { name: 'large.db', size, bytes: size, ended: true },
      { name: 'last.csv', size: 5, bytes: 5, ended: true },
    ]);
    const view = new DataView(tail.buffer);
    const u64 = (at: number): number => view.getUint32(at, true) + view.getUint32(at + 4, true) * 2 ** 32;
    const end = tail.length - 22;
    expect([view.getUint32(end, true), view.getUint16(end + 10, true), view.getUint32(end + 16, true)]).toEqual([0x0605_4b50, 3, 0xffff_ffff]);
    const locator = end - 20;
    expect(view.getUint32(locator, true)).toBe(0x0706_4b50);
    const endRecord = u64(locator + 8) - (total - tail.length);
    expect(view.getUint32(endRecord, true)).toBe(0x0606_4b50);
    expect(u64(endRecord + 32)).toBe(3);
    let at = u64(endRecord + 48) - (total - tail.length);
    const directory: { name: string; version: number; extra: number[] }[] = [];
    while (view.getUint32(at, true) === 0x0201_4b50) {
      const [name, extra] = [view.getUint16(at + 28, true), view.getUint16(at + 30, true)];
      const values = Array.from({ length: Math.max(0, (extra - 4) / 8) }, (_, i) => u64(at + 46 + name + 4 + 8 * i));
      directory.push({ name: strFromU8(tail.subarray(at + 46, at + 46 + name)), version: view.getUint16(at + 6, true), extra: values });
      at += 46 + name + extra;
    }
    expect(at).toBe(endRecord);
    expect(directory.map((entry) => [entry.name, entry.version, entry.extra.length])).toEqual([
      ['first.csv', 20, 0],
      ['large.db', 45, 2],
      ['last.csv', 45, 1],
    ]);
    expect(directory[1]?.extra).toEqual([size, size]);
    expect(directory[2]?.extra[0]).toBeGreaterThan(size);
  }, 120_000);

  it('stops when a file changes between its two reads', async () => {
    let calls = 0;
    const zip = zipStream(async () => undefined);
    const open = (): ByteReader => fileReader(strToU8(calls++ === 0 ? 'first' : 'other'), [])();
    await expect(zip.addStored('openhoop.db', open)).rejects.toThrow('changed');
  });

  it('stops at the first failed write', async () => {
    const zip = zipStream(async () => {
      throw new Error('disk full');
    });
    await expect(zip.addStored('big.db', fileReader(pseudoRandomBytes(2 * ZIP_CHUNK_BYTES, 3), []))).rejects.toThrow('disk full');
  });
});
