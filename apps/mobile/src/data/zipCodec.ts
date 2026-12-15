import { requireOptionalNativeModule } from 'expo';
import { inflateSync } from 'fflate';

import { crc32, jsEntryDeflater, type Checksum, type EntryDeflate, type EntryDeflater } from './zipStream';

export interface ZipCodecModule {
  deflateSegment(raw: Uint8Array, crc: number): Promise<unknown>;
  fileChecksum(uri: string): Promise<unknown>;
}

const CRC_BYTES = 4;
/** An empty final block with fixed codes: closes a stream of sync-flushed segments, as it ends an empty one. */
const FINAL_BLOCK = new Uint8Array([0x03, 0x00]);
/** Half noise, so each push deflates to more than the 64 KB native output buffer and its refill loop runs. */
const PROBE_BYTES = 400_000;
const PROBE_CUT = 150_001;

function asBytes(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return null;
}

/** The bridge copies a whole buffer, so a view into a larger one goes over as its own copy. */
function owned(piece: Uint8Array): Uint8Array {
  return piece.byteOffset === 0 && piece.byteLength === piece.buffer.byteLength ? piece : piece.slice();
}

export function splitSegment(value: unknown): { crc: number; blob: Uint8Array } | null {
  const bytes = asBytes(value);
  if (bytes === null || bytes.length <= CRC_BYTES) return null;
  const crc = new DataView(bytes.buffer, bytes.byteOffset, CRC_BYTES).getUint32(0, true);
  return { crc, blob: bytes.subarray(CRC_BYTES) };
}

export function readChecksum(value: unknown): Checksum | null {
  if (!Array.isArray(value) || value.length !== 2) return null;
  const [crc, size]: unknown[] = value;
  if (typeof crc !== 'number' || typeof size !== 'number') return null;
  if (!Number.isInteger(crc) || crc < 0 || crc > 0xffff_ffff || !Number.isSafeInteger(size) || size < 0) return null;
  return { crc, size };
}

function nativeDeflate(module: ZipCodecModule): EntryDeflate {
  const chunks: Uint8Array[] = [];
  let crc = 0;
  return {
    push: async (piece) => {
      if (piece.length === 0) return;
      const out = splitSegment(await module.deflateSegment(owned(piece), crc));
      if (out === null) throw new Error('The zip segment could not be compressed');
      crc = out.crc;
      chunks.push(out.blob);
    },
    end: async () => ({ crc, chunks: [...chunks, FINAL_BLOCK] }),
  };
}

function probe(): Uint8Array {
  const raw = new Uint8Array(PROBE_BYTES);
  let state = 0x2545f491;
  for (let i = 0; i < raw.length; i++) {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    raw[i] = i % 2 === 0 ? state >>> 24 : 0x30 + (i % 10);
  }
  return raw;
}

function joined(chunks: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

async function nativeMatches(module: ZipCodecModule): Promise<boolean> {
  const raw = probe();
  try {
    const deflate = nativeDeflate(module);
    await deflate.push(raw.subarray(0, PROBE_CUT));
    await deflate.push(raw.subarray(PROBE_CUT));
    const { crc, chunks } = await deflate.end();
    return crc === crc32(0, raw) && sameBytes(inflateSync(joined(chunks)), raw);
  } catch {
    return false;
  }
}

/** Deflates zip entries with the phone's own zlib once it gives the same bytes back as the JavaScript one. */
export function zipEntryDeflater(module: ZipCodecModule | null): EntryDeflater {
  let usable: Promise<boolean> | null = null;
  return () => {
    let inner: Promise<EntryDeflate> | null = null;
    const pick = (): Promise<EntryDeflate> => {
      inner ??= (async () => {
        if (module === null) return jsEntryDeflater();
        usable ??= nativeMatches(module);
        return (await usable) ? nativeDeflate(module) : jsEntryDeflater();
      })();
      return inner;
    };
    return {
      push: async (piece) => (await pick()).push(piece),
      end: async () => (await pick()).end(),
    };
  };
}

export interface ProbeFile {
  uri: string;
  bytes: Uint8Array;
}

/** A whole-file checksum from the phone's own code, once it agrees with JavaScript on a small file of known bytes. */
export function fileChecksummer(module: ZipCodecModule | null): (uri: string, probeFile: () => ProbeFile) => Promise<Checksum | null> {
  let usable: Promise<boolean> | null = null;
  const read = async (uri: string): Promise<Checksum | null> => {
    if (module === null) return null;
    try {
      return readChecksum(await module.fileChecksum(uri));
    } catch {
      return null;
    }
  };
  return async (uri, probeFile) => {
    if (module === null) return null;
    usable ??= (async () => {
      try {
        const file = probeFile();
        const sum = await read(file.uri);
        return sum !== null && sum.size === file.bytes.length && sum.crc === crc32(0, file.bytes);
      } catch {
        return false;
      }
    })();
    return (await usable) ? read(uri) : null;
  };
}

const nativeModule = requireOptionalNativeModule<ZipCodecModule>('OpenHoopChunkCodec');

export const nativeEntryDeflater: EntryDeflater = zipEntryDeflater(nativeModule);
export const nativeFileChecksum = fileChecksummer(nativeModule);
