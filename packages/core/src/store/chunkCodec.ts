import { deflateSync, inflateSync } from 'fflate';
import { sha256 } from '@noble/hashes/sha2.js';
import { readUint32LE } from '@openhoop/protocol';

export class ChunkIntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ChunkIntegrityError';
  }
}

export interface EncodedChunk {
  blob: Uint8Array;
  sha256: Uint8Array;
  frameCount: number;
}

export function encodeChunk(frames: readonly Uint8Array[]): EncodedChunk {
  let total = 0;
  for (const frame of frames) total += 4 + frame.length;
  const raw = new Uint8Array(total);
  const view = new DataView(raw.buffer);
  let offset = 0;
  for (const frame of frames) {
    view.setUint32(offset, frame.length, true);
    raw.set(frame, offset + 4);
    offset += 4 + frame.length;
  }
  return { ...compressChunk(raw), frameCount: frames.length };
}

const LENGTH_PREFIX = 4;

export interface CompressedChunk {
  blob: Uint8Array;
  sha256: Uint8Array;
}

/** Deflates a chunk's length-prefixed frames (raw DEFLATE, RFC 1951) and hashes them with SHA-256. */
export type ChunkCompressor = (raw: Uint8Array) => Promise<CompressedChunk>;

export function compressChunk(raw: Uint8Array): CompressedChunk {
  return { blob: deflateSync(raw), sha256: sha256(raw) };
}

export class ChunkBuilder {
  private readonly list: Uint8Array[] = [];
  private total = 0;
  private result: EncodedChunk | null = null;

  get frames(): readonly Uint8Array[] {
    return this.list;
  }

  add(frame: Uint8Array): void {
    if (this.result !== null) throw new Error('This chunk is already encoded; start a new one');
    this.list.push(frame.slice());
    this.total += LENGTH_PREFIX + frame.length;
  }

  /** Appends an already-owned immutable frame buffer without making a defensive copy. */
  addOwned(frame: Uint8Array): void {
    if (this.result !== null) throw new Error('This chunk is already encoded; start a new one');
    this.list.push(frame);
    this.total += LENGTH_PREFIX + frame.length;
  }

  raw(): Uint8Array {
    const raw = new Uint8Array(this.total);
    const view = new DataView(raw.buffer);
    let offset = 0;
    for (const frame of this.list) {
      view.setUint32(offset, frame.length, true);
      raw.set(frame, offset + LENGTH_PREFIX);
      offset += LENGTH_PREFIX + frame.length;
    }
    return raw;
  }

  encode(): EncodedChunk {
    this.result ??= { ...compressChunk(this.raw()), frameCount: this.list.length };
    return this.result;
  }

  async encodeWith(compress: ChunkCompressor | undefined): Promise<EncodedChunk> {
    if (compress === undefined || this.result !== null) return this.encode();
    const { blob, sha256: hash } = await compress(this.raw());
    this.result = { blob, sha256: hash, frameCount: this.list.length };
    return this.result;
  }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export interface InflatedChunk {
  raw: Uint8Array;
  /** The SHA-256 of `raw`, worked out from the inflated bytes. */
  sha256: Uint8Array;
}

/** Inflates raw DEFLATE that ends with its final block and hashes the result; null when it cannot. */
export type ChunkInflater = (blob: Uint8Array) => InflatedChunk | null;

let inflater: ChunkInflater | null = null;

/** Null goes back to JavaScript. */
export function setChunkInflater(next: ChunkInflater | null): void {
  inflater = next;
}

export function decodeChunk(blob: Uint8Array, expectedSha256: Uint8Array): Uint8Array[] {
  const fast = inflater?.(blob) ?? null;
  // Only a chunk that is whole takes the fast way: JavaScript judges and names every fault.
  if (fast !== null && sameBytes(fast.sha256, expectedSha256)) return splitFrames(fast.raw);
  return splitFrames(inflateChecked(blob, expectedSha256));
}

function inflateChecked(blob: Uint8Array, expectedSha256: Uint8Array): Uint8Array {
  let raw: Uint8Array;
  try {
    raw = inflateSync(blob);
  } catch {
    throw new ChunkIntegrityError('Raw chunk is corrupted: the compressed data cannot be inflated');
  }
  if (!sameBytes(sha256(raw), expectedSha256)) {
    throw new ChunkIntegrityError('Raw chunk is corrupted: SHA-256 checksum does not match');
  }
  return raw;
}

function splitFrames(raw: Uint8Array): Uint8Array[] {
  const frames: Uint8Array[] = [];
  let offset = 0;
  while (offset < raw.length) {
    const prefix = readUint32LE(raw, offset);
    if (!prefix.ok) throw new ChunkIntegrityError('Raw chunk is corrupted: truncated length prefix');
    const length = prefix.value;
    offset += LENGTH_PREFIX;
    if (offset + length > raw.length) throw new ChunkIntegrityError('Raw chunk is corrupted: truncated frame');
    frames.push(raw.slice(offset, offset + length));
    offset += length;
  }
  return frames;
}
