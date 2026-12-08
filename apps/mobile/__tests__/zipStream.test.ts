import { strToU8, unzipSync } from 'fflate';

import { ZIP_CHUNK_BYTES, zipStream, type ReadBytes } from '@/data/zipStream';

function pseudoRandomBytes(length: number, seed: number): Uint8Array {
  const out = new Uint8Array(length);
  let state = seed;
  for (let i = 0; i < length; i++) {
    state = (state * 1_103_515_245 + 12_345) >>> 0;
    out[i] = state >>> 24;
  }
  return out;
}

function reader(bytes: Uint8Array): { read: ReadBytes; largest: () => number } {
  let offset = 0;
  let largest = 0;
  return {
    read: async (length) => {
      largest = Math.max(largest, length);
      const chunk = bytes.slice(offset, offset + length);
      offset += chunk.length;
      return chunk;
    },
    largest: () => largest,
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

describe('zipStream', () => {
  it('writes a large export in small pieces that unzip to the same files', async () => {
    const database = pseudoRandomBytes(5 * ZIP_CHUNK_BYTES + 123, 7);
    const stored = pseudoRandomBytes(3 * ZIP_CHUNK_BYTES + 5, 11);
    const csv = strToU8('t,hr\r\n'.concat(Array.from({ length: 200_000 }, (_, i) => `${i},${60 + (i % 40)}\r\n`).join('')));
    const chunks: Uint8Array[] = [];
    const zip = zipStream(async (chunk) => {
      chunks.push(chunk.slice());
    });
    const source = reader(database);

    await zip.addBytes('samples_1hz.csv', csv, 1);
    await zip.addBytes('kept/old.db', stored, 0);
    await zip.addBytes('empty.csv', new Uint8Array(0), 1);
    await zip.addStream('openhoop.db', source.read);
    await zip.finish();

    const files = unzipSync(concat(chunks));
    expect(Object.keys(files).sort()).toEqual(['empty.csv', 'kept/old.db', 'openhoop.db', 'samples_1hz.csv']);
    expect(files['samples_1hz.csv']).toEqual(csv);
    expect(files['kept/old.db']).toEqual(stored);
    expect(files['empty.csv']).toEqual(new Uint8Array(0));
    expect(files['openhoop.db']).toEqual(database);
    expect(Math.max(...chunks.map((chunk) => chunk.length))).toBeLessThanOrEqual(ZIP_CHUNK_BYTES + 1024);
    expect(source.largest()).toBe(ZIP_CHUNK_BYTES);
  });

  it('stops at the first failed write', async () => {
    const zip = zipStream(async () => {
      throw new Error('disk full');
    });
    await expect(zip.addBytes('a.csv', strToU8('x'), 1)).rejects.toThrow('disk full');
  });
});
