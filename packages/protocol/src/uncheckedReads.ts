/*
 * Every second of history goes through the reads below, on a phone engine without a JIT, where checking each byte made
 * decoding a record about 13% slower. They assert that the bytes are there, so they are only for a range that the caller
 * has just checked as a whole, such as a record against its length. Anything else uses the readers in bytes.ts.
 */

export function uint16Unchecked(raw: Uint8Array, o: number): number {
  return (raw[o] as number) | ((raw[o + 1] as number) << 8);
}

export function int16Unchecked(raw: Uint8Array, o: number): number {
  return (((raw[o] as number) | ((raw[o + 1] as number) << 8)) << 16) >> 16;
}

export function uint32Unchecked(raw: Uint8Array, o: number): number {
  return ((raw[o] as number) | ((raw[o + 1] as number) << 8) | ((raw[o + 2] as number) << 16) | ((raw[o + 3] as number) << 24)) >>> 0;
}

const FLOAT_BYTES = new Uint8Array(4);
const FLOAT_BITS = new DataView(FLOAT_BYTES.buffer);

export function float32Unchecked(raw: Uint8Array, o: number): number {
  FLOAT_BYTES[0] = raw[o] as number;
  FLOAT_BYTES[1] = raw[o + 1] as number;
  FLOAT_BYTES[2] = raw[o + 2] as number;
  FLOAT_BYTES[3] = raw[o + 3] as number;
  return FLOAT_BITS.getFloat32(0, true);
}

/** Signed 18-bit samples, each in the low bits of three big-endian bytes. */
export function int18ArrayUnchecked(raw: Uint8Array, o: number, count: number): number[] {
  const out = new Array<number>(count);
  for (let i = 0, at = o; i < count; i++, at += 3) {
    out[i] = ((((raw[at] as number) << 16) | ((raw[at + 1] as number) << 8) | (raw[at + 2] as number)) << 14) >> 14;
  }
  return out;
}
