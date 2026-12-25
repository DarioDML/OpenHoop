import { describe, expect, it } from 'vitest';
import { ByteBoundsError, ByteReader, float32At, int16At, uint16At, uint32At } from '../src/index';
import { crc16ModbusRange, crc32Range } from '../src/crc';
import { float32Unchecked, int16Unchecked, int18ArrayUnchecked, uint16Unchecked, uint32Unchecked } from '../src/uncheckedReads';

const BYTES = Uint8Array.from({ length: 64 }, (_, i) => (i * 73 + 129) & 0xff);
const INSIDE = new Uint8Array(BYTES.buffer, 7, 40);

describe('reads without a check', () => {
  it.each([
    ['uint16', uint16Unchecked, uint16At, 2],
    ['int16', int16Unchecked, int16At, 2],
    ['uint32', uint32Unchecked, uint32At, 4],
    ['float32', float32Unchecked, float32At, 4],
  ] as const)('give exactly what the checked %s reader gives at every offset that fits', (_name, unchecked, checked, size) => {
    for (const bytes of [BYTES, INSIDE]) {
      for (let o = 0; o + size <= bytes.length; o++) expect(Object.is(unchecked(bytes, o), checked(bytes, o))).toBe(true);
    }
  });

  it('keep the sign and only the low 18 bits of each sample', () => {
    const raw = Uint8Array.of(0x01, 0xff, 0xff, 0x02, 0x00, 0x00, 0xfc, 0x00, 0x01);
    expect(int18ArrayUnchecked(raw, 0, 3)).toEqual([131_071, -131_072, 1]);
    expect(int18ArrayUnchecked(raw, 3, 0)).toEqual([]);
  });

  it('are reached through a reader that checks the whole run first', () => {
    expect(new ByteReader(INSIDE).i18Array(37, 1)).toEqual(int18ArrayUnchecked(INSIDE, 37, 1));
    expect(() => new ByteReader(INSIDE).i18Array(38, 1)).toThrow(ByteBoundsError);
    for (const count of [0.5, -1, Number.NaN]) expect(() => new ByteReader(INSIDE).i18Array(0, count)).toThrow(ByteBoundsError);
  });
});

describe('checksums of a range', () => {
  it.each([[-1, 4], [0, 41], [5, 4], [0.5, 4], [0, 4.5], [Number.NaN, 4], [0, Number.NaN], [0, 2 ** 32]])('refuse bytes %s to %s of 40', (start, end) => {
    expect(() => crc16ModbusRange(INSIDE, start, end)).toThrow(ByteBoundsError);
    expect(() => crc32Range(INSIDE, start, end)).toThrow(ByteBoundsError);
  });

  it('cover the exact range of a view and nothing around it', () => {
    const copy = INSIDE.slice(3, 40);
    expect(crc16ModbusRange(INSIDE, 3, 40)).toBe(crc16ModbusRange(copy, 0, 37));
    expect(crc32Range(INSIDE, 3, 40)).toBe(crc32Range(copy, 0, 37));
  });
});
