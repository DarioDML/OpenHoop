import { requireOptionalNativeModule } from 'expo';
import { inflateSync } from 'fflate';
import { compressChunk, setChunkInflater, type ChunkCompressor, type ChunkInflater, type CompressedChunk } from '@openhoop/core';

export interface ChunkCodecModule {
  compress(raw: Uint8Array): Promise<unknown>;
  /** Missing in an app that is older than its JavaScript. */
  decompress?(blob: Uint8Array): unknown;
}

const SHA256_BYTES = 32;
const PROBE_BYTES = 4096;

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function asBytes(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return null;
}

export function splitCompressed(value: unknown): CompressedChunk | null {
  const bytes = asBytes(value);
  if (bytes === null || bytes.length <= SHA256_BYTES) return null;
  return { sha256: bytes.slice(0, SHA256_BYTES), blob: bytes.slice(SHA256_BYTES) };
}

function probe(): Uint8Array {
  const raw = new Uint8Array(PROBE_BYTES);
  let state = 0x2545f491;
  for (let i = 0; i < raw.length; i++) {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    raw[i] = i % 7 === 0 ? state >>> 24 : i & 0x3f;
  }
  return raw;
}

function inflates(blob: Uint8Array, raw: Uint8Array): boolean {
  try {
    return sameBytes(inflateSync(blob), raw);
  } catch {
    return false;
  }
}

async function nativeMatches(module: ChunkCodecModule): Promise<boolean> {
  const raw = probe();
  try {
    const out = splitCompressed(await module.compress(raw));
    return out !== null && sameBytes(out.sha256, compressChunk(raw).sha256) && inflates(out.blob, raw);
  } catch {
    return false;
  }
}

/** Uses the phone's own deflate and SHA-256 once they give the same result as the JavaScript codec. */
export function chunkCompressor(module: ChunkCodecModule | null): ChunkCompressor {
  let usable: Promise<boolean> | null = null;
  return async (raw) => {
    if (module === null) return compressChunk(raw);
    usable ??= nativeMatches(module);
    if (!(await usable)) return compressChunk(raw);
    try {
      return splitCompressed(await module.compress(raw)) ?? compressChunk(raw);
    } catch {
      return compressChunk(raw);
    }
  };
}

/** Uses the phone's own inflate and SHA-256 once they give the same result as the JavaScript codec. */
export function chunkInflater(module: ChunkCodecModule | null): ChunkInflater {
  let usable: boolean | null = null;
  const inflate: ChunkInflater = (blob) => {
    try {
      const out = splitCompressed(module?.decompress?.(blob));
      return out === null ? null : { raw: out.blob, sha256: out.sha256 };
    } catch {
      return null;
    }
  };
  const matches = (): boolean => {
    const raw = probe();
    const { blob, sha256 } = compressChunk(raw);
    const out = inflate(blob);
    return out !== null && sameBytes(out.raw, raw) && sameBytes(out.sha256, sha256);
  };
  return (blob) => {
    usable ??= module?.decompress !== undefined && matches();
    return usable ? inflate(blob) : null;
  };
}

const nativeModule = requireOptionalNativeModule<ChunkCodecModule>('OpenHoopChunkCodec');

export const nativeChunkCompressor: ChunkCompressor = chunkCompressor(nativeModule);

export function installNativeInflater(): void {
  setChunkInflater(chunkInflater(nativeModule));
}
