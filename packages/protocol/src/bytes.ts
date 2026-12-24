import { int18ArrayUnchecked } from './uncheckedReads';

// Bound here for the same reason as in records.ts.
const i18Array = int18ArrayUnchecked;

export function toHex(b: Uint8Array): string {
  let out = '';
  for (const v of b) out += v.toString(16).padStart(2, '0');
  return out;
}

export function fromHex(hex: string): Uint8Array {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) throw new RangeError('invalid hex string');
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(hex.slice(2 * i, 2 * i + 2), 16);
  return out;
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export interface ReadError {
  readonly kind: 'out-of-bounds';
  readonly offset: number;
  readonly wanted: number;
  readonly available: number;
}

export type ReadResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: ReadError };

/** Stays a RangeError so that callers written for the engine's own error keep working. */
export class ByteBoundsError extends RangeError implements ReadError {
  readonly kind = 'out-of-bounds';

  constructor(
    readonly offset: number,
    readonly wanted: number,
    readonly available: number,
  ) {
    super(`cannot read ${wanted} bytes at offset ${offset} of ${available}`);
    this.name = 'ByteBoundsError';
  }
}

/** (x | 0) === x holds for whole numbers only, and costs far less than Number.isInteger without a JIT. */
function fits(offset: number, wanted: number, available: number): boolean {
  return (offset | 0) === offset && (wanted | 0) === wanted && offset >= 0 && wanted >= 0 && offset + wanted <= available;
}

export function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function readWith<T>(bytes: Uint8Array, offset: number, wanted: number, read: () => T): ReadResult<T> {
  if (!fits(offset, wanted, bytes.length)) return { ok: false, error: { kind: 'out-of-bounds', offset, wanted, available: bytes.length } };
  return { ok: true, value: read() };
}

export function readUint8(bytes: Uint8Array, offset: number): ReadResult<number> {
  return readWith(bytes, offset, 1, () => viewOf(bytes).getUint8(offset));
}

export function readUint16LE(bytes: Uint8Array, offset: number): ReadResult<number> {
  return readWith(bytes, offset, 2, () => viewOf(bytes).getUint16(offset, true));
}

export function readUint32LE(bytes: Uint8Array, offset: number): ReadResult<number> {
  return readWith(bytes, offset, 4, () => viewOf(bytes).getUint32(offset, true));
}

/** A copy, so the result neither changes with the buffer it came from nor reaches the rest of it. */
export function readSlice(bytes: Uint8Array, offset: number, length: number): ReadResult<Uint8Array> {
  return readWith(bytes, offset, length, () => bytes.slice(offset, offset + length));
}

export function uint8At(bytes: Uint8Array, offset: number): number {
  const b0 = bytes[offset];
  if (b0 === undefined) throw new ByteBoundsError(offset, 1, bytes.length);
  return b0;
}

export function uint16At(bytes: Uint8Array, offset: number): number {
  const b0 = bytes[offset];
  const b1 = bytes[offset + 1];
  if (b0 === undefined || b1 === undefined) throw new ByteBoundsError(offset, 2, bytes.length);
  return b0 | (b1 << 8);
}

export function uint32At(bytes: Uint8Array, offset: number): number {
  const b0 = bytes[offset];
  const b1 = bytes[offset + 1];
  const b2 = bytes[offset + 2];
  const b3 = bytes[offset + 3];
  if (b0 === undefined || b1 === undefined || b2 === undefined || b3 === undefined) throw new ByteBoundsError(offset, 4, bytes.length);
  return (b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)) >>> 0;
}

export function int16At(bytes: Uint8Array, offset: number): number {
  return (uint16At(bytes, offset) << 16) >> 16;
}

const FLOAT_BYTES = new Uint8Array(4);
const FLOAT_BITS = viewOf(FLOAT_BYTES);

export function float32At(bytes: Uint8Array, offset: number): number {
  const b0 = bytes[offset];
  const b1 = bytes[offset + 1];
  const b2 = bytes[offset + 2];
  const b3 = bytes[offset + 3];
  if (b0 === undefined || b1 === undefined || b2 === undefined || b3 === undefined) throw new ByteBoundsError(offset, 4, bytes.length);
  FLOAT_BYTES[0] = b0;
  FLOAT_BYTES[1] = b1;
  FLOAT_BYTES[2] = b2;
  FLOAT_BYTES[3] = b3;
  return FLOAT_BITS.getFloat32(0, true);
}

/** Reads up to `end`, so that a trailer such as a checksum cannot be read as data. */
export class ByteReader {
  readonly length: number;
  /** Ends where the reader ends, for a run of reads that `require` has checked as a whole. */
  readonly view: DataView;

  constructor(
    private readonly raw: Uint8Array,
    end: number = raw.length,
  ) {
    this.length = Math.min(end, raw.length);
    this.view = new DataView(raw.buffer, raw.byteOffset, this.length);
  }

  // Whole numbers go through the array: without a JIT that costs less than a bounds check plus a DataView call.
  u8(o: number): number {
    const b0 = this.raw[o];
    if (b0 === undefined || o >= this.length) throw new ByteBoundsError(o, 1, this.length);
    return b0;
  }

  i8(o: number): number {
    return (this.u8(o) << 24) >> 24;
  }

  u16(o: number): number {
    const b0 = this.raw[o];
    const b1 = this.raw[o + 1];
    if (b0 === undefined || b1 === undefined || o + 2 > this.length) throw new ByteBoundsError(o, 2, this.length);
    return b0 | (b1 << 8);
  }

  i16(o: number): number {
    return (this.u16(o) << 16) >> 16;
  }

  u32(o: number): number {
    return this.i32(o) >>> 0;
  }

  i32(o: number): number {
    const b0 = this.raw[o];
    const b1 = this.raw[o + 1];
    const b2 = this.raw[o + 2];
    const b3 = this.raw[o + 3];
    if (b0 === undefined || b1 === undefined || b2 === undefined || b3 === undefined || o + 4 > this.length) throw new ByteBoundsError(o, 4, this.length);
    return b0 | (b1 << 8) | (b2 << 16) | (b3 << 24);
  }

  f32(o: number): number {
    this.require(o, 4);
    return this.view.getFloat32(o, true);
  }

  require(o: number, wanted: number): void {
    if (!fits(o, wanted, this.length)) throw new ByteBoundsError(o, wanted, this.length);
  }

  private requireArray(o: number, count: number, size: number): void {
    const wanted = (count | 0) === count ? size * count : Number.NaN;
    if (!fits(o, wanted, this.length)) throw new ByteBoundsError(o, wanted, this.length);
  }

  i16Array(o: number, count: number): number[] {
    this.requireArray(o, count, 2);
    const view = this.view;
    const out = new Array<number>(count);
    for (let i = 0; i < count; i++) out[i] = view.getInt16(o + 2 * i, true);
    return out;
  }

  /** Signed 18-bit samples, each in the low bits of three big-endian bytes. */
  i18Array(o: number, count: number): number[] {
    this.requireArray(o, count, 3);
    return i18Array(this.raw, o, count);
  }

  i32Array(o: number, count: number): number[] {
    this.requireArray(o, count, 4);
    const view = this.view;
    const out = new Array<number>(count);
    for (let i = 0; i < count; i++) out[i] = view.getInt32(o + 4 * i, true);
    return out;
  }

  bytes(o: number, n: number): Uint8Array {
    this.require(o, n);
    return this.raw.slice(o, o + n);
  }
}

export function attempt<T>(read: () => T): T | null {
  try {
    return read();
  } catch (e) {
    if (e instanceof RangeError) return null;
    throw e;
  }
}
