import { describe, expect, it } from 'vitest';
import { ByteBoundsError, ByteReader, attempt, float32At, int16At, readSlice, readUint16LE, readUint32LE, readUint8, uint8At, uint16At, uint32At } from '../src/index';
import { crc16ModbusRange, crc32Range } from '../src/crc';
import type { ReadResult } from '../src/index';

const DATA = Uint8Array.of(0x01, 0x82, 0x03, 0xff, 0xfe);
const BAD_OFFSETS = [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 2 ** 53];

const READERS: { name: string; size: number; read: (b: Uint8Array, o: number) => ReadResult<number>; at: (b: Uint8Array, o: number) => number; first: number; last: number }[] = [
  { name: 'uint8', size: 1, read: readUint8, at: uint8At, first: 0x01, last: 0xfe },
  { name: 'uint16', size: 2, read: readUint16LE, at: uint16At, first: 0x8201, last: 0xfeff },
  { name: 'uint32', size: 4, read: readUint32LE, at: uint32At, first: 0xff038201, last: 0xfeff0382 },
];

function outOfBounds(offset: number, wanted: number, available: number): ReadResult<never> {
  return { ok: false, error: { kind: 'out-of-bounds', offset, wanted, available } };
}

function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return null;
}

describe.each(READERS)('$name', ({ size, read, at, first, last }) => {
  it('reads the first and the last value that fit', () => {
    expect(read(DATA, 0)).toEqual({ ok: true, value: first });
    expect(read(DATA, DATA.length - size)).toEqual({ ok: true, value: last });
    expect(at(DATA, 0)).toBe(first);
    expect(at(DATA, DATA.length - size)).toBe(last);
  });

  it('reports one past the end with offset, wanted and available', () => {
    const offset = DATA.length - size + 1;
    expect(read(DATA, offset)).toEqual(outOfBounds(offset, size, DATA.length));
    expect(thrownBy(() => at(DATA, offset))).toMatchObject({ name: 'ByteBoundsError', offset, wanted: size, available: DATA.length });
  });

  it('reports a read from an empty buffer', () => {
    expect(read(new Uint8Array(0), 0)).toEqual(outOfBounds(0, size, 0));
    expect(() => at(new Uint8Array(0), 0)).toThrow(ByteBoundsError);
  });

  it.each(BAD_OFFSETS)('refuses offset %s', (offset) => {
    expect(read(DATA, offset)).toEqual(outOfBounds(offset, size, DATA.length));
    expect(() => at(DATA, offset)).toThrow(ByteBoundsError);
  });

  it('stays inside a view that starts in the middle of its buffer', () => {
    const view = Uint8Array.of(0xaa, 0xbb, ...DATA, 0xcc, 0xdd, 0xee, 0xff).subarray(2, 2 + DATA.length);
    expect(read(view, 0)).toEqual({ ok: true, value: first });
    expect(read(view, DATA.length - size)).toEqual({ ok: true, value: last });
    expect(read(view, DATA.length)).toEqual(outOfBounds(DATA.length, size, DATA.length));
    expect(() => at(view, DATA.length)).toThrow(ByteBoundsError);
    expect(() => at(view, -1)).toThrow(ByteBoundsError);
  });
});

describe('readSlice', () => {
  it('copies, so neither side sees a later change of the other', () => {
    const source = Uint8Array.from(DATA);
    const slice = readSlice(source, 1, 2);
    if (!slice.ok) throw new Error('slice expected');
    source[1] = 0;
    expect([...slice.value]).toEqual([0x82, 0x03]);
    slice.value[1] = 0x55;
    expect(source[2]).toBe(0x03);
    expect(slice.value.buffer.byteLength).toBe(2);
  });

  it('allows an empty slice up to the end and nothing past it', () => {
    expect(readSlice(DATA, DATA.length, 0)).toEqual({ ok: true, value: new Uint8Array(0) });
    expect(readSlice(DATA, DATA.length + 1, 0)).toEqual(outOfBounds(DATA.length + 1, 0, DATA.length));
    expect(readSlice(DATA, 0, DATA.length)).toEqual({ ok: true, value: DATA });
    expect(readSlice(DATA, 1, DATA.length)).toEqual(outOfBounds(1, DATA.length, DATA.length));
  });

  it('never leaves a view, although its buffer goes on', () => {
    const view = Uint8Array.of(9, 1, 2, 9, 9).subarray(1, 3);
    expect(readSlice(view, 0, 3)).toEqual(outOfBounds(0, 3, 2));
    expect(readSlice(view, -1, 2)).toEqual(outOfBounds(-1, 2, 2));
    expect(readSlice(view, 0, 2)).toEqual({ ok: true, value: Uint8Array.of(1, 2) });
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])('refuses length %s', (length) => {
    expect(readSlice(DATA, 0, length)).toEqual(outOfBounds(0, length, DATA.length));
  });
});

describe('signed and float reads', () => {
  it('sign-extends and reads any float bits', () => {
    expect(int16At(DATA, 3)).toBe(-257);
    expect(int16At(Uint8Array.of(0xff, 0x7f), 0)).toBe(32767);
    expect(float32At(Uint8Array.of(9, 0, 0, 0x80, 0xbf), 1)).toBe(-1);
    expect(float32At(Uint8Array.of(0, 0, 0xc0, 0x7f), 0)).toBeNaN();
    expect(() => int16At(DATA, 4)).toThrow(ByteBoundsError);
    expect(() => float32At(DATA, 2)).toThrow(ByteBoundsError);
  });

  it('reads 18-bit big-endian samples', () => {
    const r = new ByteReader(Uint8Array.of(0x01, 0xff, 0xff, 0x02, 0, 0, 0xfc, 0, 1, 0xff, 0xff, 0xff));
    expect(r.i18Array(0, 4)).toEqual([131071, -131072, 1, -1]);
    expect(() => r.i18Array(1, 4)).toThrow(ByteBoundsError);
  });
});

describe('ByteReader', () => {
  const r = new ByteReader(DATA, 4);
  const reads: [string, number, (o: number) => unknown][] = [
    ['u8', 1, (o) => r.u8(o)],
    ['i8', 1, (o) => r.i8(o)],
    ['u16', 2, (o) => r.u16(o)],
    ['i16', 2, (o) => r.i16(o)],
    ['u32', 4, (o) => r.u32(o)],
    ['i32', 4, (o) => r.i32(o)],
    ['f32', 4, (o) => r.f32(o)],
  ];

  it('reads signed and float values', () => {
    expect(r.i8(1)).toBe(-126);
    expect(r.i16(2)).toBe(-253);
    expect(r.i32(0)).toBe(-16547327);
    expect(new ByteReader(Uint8Array.of(0, 0, 0x80, 0x3f)).f32(0)).toBe(1);
  });

  it.each(reads)('%s throws a ByteBoundsError instead of the engine error', (_name, size, read) => {
    expect(() => read(4 - size)).not.toThrow();
    expect(thrownBy(() => read(5 - size))).toMatchObject({ name: 'ByteBoundsError', offset: 5 - size, wanted: size, available: 4 });
    for (const offset of BAD_OFFSETS) expect(() => read(offset)).toThrow(ByteBoundsError);
  });

  it('reads arrays after one length check', () => {
    const data = new ByteReader(Uint8Array.of(1, 0, 0xff, 0xff, 2, 0, 0, 0));
    expect(data.i16Array(0, 3)).toEqual([1, -1, 2]);
    expect(data.i32Array(0, 2)).toEqual([-65535, 2]);
    expect(data.i16Array(8, 0)).toEqual([]);
    expect(thrownBy(() => data.i16Array(4, 3))).toMatchObject({ name: 'ByteBoundsError', offset: 4, wanted: 6, available: 8 });
    expect(thrownBy(() => data.i32Array(4, 2))).toMatchObject({ name: 'ByteBoundsError', offset: 4, wanted: 8, available: 8 });
    for (const count of [-1, 0.5, Number.NaN]) expect(() => data.i16Array(0, count)).toThrow(ByteBoundsError);
  });

  it('copies bytes and keeps the end it was given', () => {
    expect([...r.bytes(2, 2)]).toEqual([3, 0xff]);
    expect(() => r.bytes(2, 3)).toThrow(ByteBoundsError);
    expect(() => r.bytes(0, Number.NaN)).toThrow(ByteBoundsError);
  });

  it('is caught by attempt, and by callers that expect a RangeError', () => {
    expect(attempt(() => r.u8(4))).toBeNull();
    expect(thrownBy(() => r.u8(4))).toBeInstanceOf(RangeError);
  });
});

describe('checksum ranges', () => {
  const data = Uint8Array.from({ length: 40 }, (_, i) => (i * 37 + 5) & 0xff);

  it.each([[0, 40], [3, 40], [7, 24], [5, 5], [40, 40]])('covers exactly bytes %i to %i', (start, end) => {
    const own = data.slice(start, end);
    expect(crc32Range(data, start, end)).toBe(crc32Range(own, 0, own.length));
    expect(crc16ModbusRange(data, start, end)).toBe(crc16ModbusRange(own, 0, own.length));
  });

  it.each([[-1, 4], [0, 41], [9, 8], [0.5, 4], [0, Number.NaN], [41, 41]])('refuses bytes %d to %d instead of reading past the data', (start, end) => {
    expect(() => crc32Range(data, start, end)).toThrow(RangeError);
    expect(() => crc16ModbusRange(data, start, end)).toThrow(RangeError);
  });
});
