import { ByteBoundsError } from './bytes';
import { itemAt } from './guards';

/*
 * The checksum loops run over every byte the band sends, on a phone engine without a JIT. Checking each table read made
 * them about 20% slower, so they assert that a read is in range, as uncheckedReads.ts does, instead of checking it.
 * It is in range because the range is checked once before the loop and every table index is masked to the table's size.
 */

const CRC16_TABLES: Uint16Array = (() => {
  const tables = new Uint16Array(4 * 256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xa001 : c >>> 1;
    tables[n] = c;
  }
  for (let n = 0; n < 256; n++) {
    let c = itemAt(tables, n);
    for (let k = 1; k < 4; k++) {
      c = itemAt(tables, c & 0xff) ^ (c >>> 8);
      tables[k * 256 + n] = c;
    }
  }
  return tables;
})();

export function crc16ModbusRange(data: Uint8Array, start: number, end: number): number {
  if ((start | 0) !== start || (end | 0) !== end || start < 0 || start > end || end > data.length) throw new ByteBoundsError(start, end - start, data.length);
  const t = CRC16_TABLES;
  let crc = 0xffff;
  let n = start;
  const end4 = end - 3;
  for (; n < end4; n += 4) {
    const b0 = (crc ^ (data[n] as number)) & 0xff;
    const b1 = ((crc >>> 8) ^ (data[n + 1] as number)) & 0xff;
    crc =
      (t[768 + b0] as number) ^
      (t[512 + b1] as number) ^
      (t[256 + (data[n + 2] as number)] as number) ^
      (t[data[n + 3] as number] as number);
  }
  for (; n < end; n++) crc = (t[(crc ^ (data[n] as number)) & 0xff] as number) ^ (crc >>> 8);
  return crc;
}

export function crc16Modbus(data: Uint8Array): number {
  return crc16ModbusRange(data, 0, data.length);
}

const CRC32_TABLES: Uint32Array = (() => {
  const tables = new Uint32Array(8 * 256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tables[n] = c >>> 0;
  }
  for (let n = 0; n < 256; n++) {
    let c = itemAt(tables, n);
    for (let k = 1; k < 8; k++) {
      c = itemAt(tables, c & 0xff) ^ (c >>> 8);
      tables[k * 256 + n] = c >>> 0;
    }
  }
  return tables;
})();

// Slicing-by-8 using 32-bit DataView reads (far faster in both V8 JIT and --jitless/Hermes than 8 byte loads).
export function crc32Range(data: Uint8Array, start: number, end: number, previous = 0): number {
  if ((start | 0) !== start || (end | 0) !== end || start < 0 || start > end || end > data.length) throw new ByteBoundsError(start, end - start, data.length);
  const t = CRC32_TABLES;
  const len = end - start;
  let crc = ~previous;
  let n = 0;
  if (len >= 8) {
    const words = new DataView(data.buffer, data.byteOffset + start, len);
    for (; n + 8 <= len; n += 8) {
      const lo = crc ^ words.getInt32(n, true);
      const hi = words.getInt32(n + 4, true);
      crc =
        (t[1792 + (lo & 0xff)] as number) ^
        (t[1536 + ((lo >>> 8) & 0xff)] as number) ^
        (t[1280 + ((lo >>> 16) & 0xff)] as number) ^
        (t[1024 + (lo >>> 24)] as number) ^
        (t[768 + (hi & 0xff)] as number) ^
        (t[512 + ((hi >>> 8) & 0xff)] as number) ^
        (t[256 + ((hi >>> 16) & 0xff)] as number) ^
        (t[hi >>> 24] as number);
    }
  }
  for (let i = start + n; i < end; i++) crc = (t[(crc ^ (data[i] as number)) & 0xff] as number) ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

export function crc32(data: Uint8Array, previous = 0): number {
  return crc32Range(data, 0, data.length, previous);
}

/** Polynomial 0x07, start 0. The WHOOP 4.0 guards the two size bytes of a frame with it. */
export function crc8(data: Uint8Array): number {
  let crc = 0;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc & 0x80 ? (crc << 1) ^ 0x07 : crc << 1) & 0xff;
  }
  return crc;
}
