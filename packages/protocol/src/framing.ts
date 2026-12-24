const SOF = 0xaa;
const FORMAT1 = 0x01;
const BODY_OFFSET = 8;
const MIN_FRAME = 16;
const MAX_FRAME = 4096;

export class FrameError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FrameError';
  }
}

const CRC16_TABLES: Uint16Array = (() => {
  const tables = new Uint16Array(4 * 256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xa001 : c >>> 1;
    tables[n] = c;
  }
  for (let n = 0; n < 256; n++) {
    let c = tables[n] as number;
    for (let k = 1; k < 4; k++) {
      c = (tables[c & 0xff] as number) ^ (c >>> 8);
      tables[k * 256 + n] = c;
    }
  }
  return tables;
})();

function crc16ModbusRange(data: Uint8Array, start: number, end: number): number {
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
    let c = tables[n] as number;
    for (let k = 1; k < 8; k++) {
      c = (tables[c & 0xff] as number) ^ (c >>> 8);
      tables[k * 256 + n] = c >>> 0;
    }
  }
  return tables;
})();

// Slicing-by-8 using 32-bit DataView reads (far faster in both V8 JIT and --jitless/Hermes than 8 byte loads).
function crc32Range(data: Uint8Array, start: number, end: number, previous = 0): number {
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

function u16leAt(buf: Uint8Array, offset: number): number {
  return (buf[offset] as number) | ((buf[offset + 1] as number) << 8);
}

function u32leAt(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset] as number) |
      ((buf[offset + 1] as number) << 8) |
      ((buf[offset + 2] as number) << 16) |
      ((buf[offset + 3] as number) << 24)) >>>
    0
  );
}

function isValidHeader(raw: Uint8Array, offset: number): boolean {
  return crc16ModbusRange(raw, offset, offset + 6) === u16leAt(raw, offset + 6);
}

function isValidFrameRange(raw: Uint8Array, offset: number, length: number): boolean {
  if (length < MIN_FRAME) return false;
  if (raw[offset] !== SOF || raw[offset + 1] !== FORMAT1) return false;
  const declared = u16leAt(raw, offset + 2);
  if (declared + 8 !== length) return false;
  if ((declared - 4) % 4 !== 0) return false;
  if (!isValidHeader(raw, offset)) return false;
  return crc32Range(raw, offset + BODY_OFFSET, offset + length - 4) === u32leAt(raw, offset + length - 4);
}

export function validateFrame(raw: Uint8Array): void {
  if (raw.length < MIN_FRAME) throw new FrameError('too short');
  if (raw[0] !== SOF || raw[1] !== FORMAT1) throw new FrameError('not a format-1 frame');
  const declared = u16leAt(raw, 2);
  if (declared + 8 !== raw.length) {
    throw new FrameError(`length mismatch: declared ${declared}, got ${raw.length - 8}`);
  }
  if ((declared - 4) % 4 !== 0) throw new FrameError('body not 4-aligned');
  if (crc16ModbusRange(raw, 0, 6) !== u16leAt(raw, 6)) throw new FrameError('header CRC16 mismatch');
  if (crc32Range(raw, BODY_OFFSET, raw.length - 4) !== u32leAt(raw, raw.length - 4)) {
    throw new FrameError('body CRC32 mismatch');
  }
}

export function wrapFrame(body: Uint8Array, destination = 0x01, source = 0x00): Uint8Array {
  const paddedLen = (body.length + 3) & ~3;
  const out = new Uint8Array(BODY_OFFSET + paddedLen + 4);
  const declared = paddedLen + 4;
  out[0] = SOF;
  out[1] = FORMAT1;
  out[2] = declared & 0xff;
  out[3] = (declared >>> 8) & 0xff;
  out[4] = destination;
  out[5] = source;
  const hCrc = crc16ModbusRange(out, 0, 6);
  out[6] = hCrc & 0xff;
  out[7] = (hCrc >>> 8) & 0xff;
  out.set(body, BODY_OFFSET);
  const bCrc = crc32Range(out, BODY_OFFSET, BODY_OFFSET + paddedLen);
  const tail = BODY_OFFSET + paddedLen;
  out[tail] = bCrc & 0xff;
  out[tail + 1] = (bCrc >>> 8) & 0xff;
  out[tail + 2] = (bCrc >>> 16) & 0xff;
  out[tail + 3] = (bCrc >>> 24) & 0xff;
  return out;
}

function findStart(buf: Uint8Array, from: number, end: number): number {
  const limit = end - 1;
  for (let i = from; i < limit; i++) {
    if (buf[i] === SOF && buf[i + 1] === FORMAT1) return i;
  }
  return -1;
}

export class Reassembler {
  private buf: Uint8Array = new Uint8Array(512);
  private head = 0;
  private tail = 0;
  private discarded = 0;

  get discardedBytes(): number {
    return this.discarded;
  }

  feed(chunk: Uint8Array): Uint8Array[] {
    const out: Uint8Array[] = [];
    this.feedEach(chunk, (frame) => out.push(frame));
    return out;
  }

  private append(chunk: Uint8Array, from = 0): void {
    const len = chunk.length - from;
    if (len <= 0) return;
    const remaining = this.tail - this.head;
    if (this.buf.length - this.tail < len) {
      if (remaining === 0) {
        this.head = 0;
        this.tail = 0;
      } else if (this.buf.length - remaining >= len) {
        this.buf.copyWithin(0, this.head, this.tail);
        this.head = 0;
        this.tail = remaining;
      }
      if (this.buf.length - this.tail < len) {
        let cap = this.buf.length || 512;
        while (cap < remaining + len) cap *= 2;
        const next = new Uint8Array(cap);
        if (remaining > 0) next.set(this.buf.subarray(this.head, this.tail), 0);
        this.buf = next;
        this.head = 0;
        this.tail = remaining;
      }
    }
    this.buf.set(from === 0 ? chunk : chunk.subarray(from), this.tail);
    this.tail += len;
  }

  /** Stops waiting for the rest of a frame that was cut off and hands over the intact frames behind it. False when nothing was cut. */
  skipCut(onFrame: (frame: Uint8Array) => void): boolean {
    if (this.head === this.tail) return false;
    while (this.head < this.tail) {
      this.discarded += 1;
      this.head += 1;
      this.feedEach(new Uint8Array(0), onFrame);
    }
    return true;
  }

  // onFrame runs as each frame is found, so discardedBytes read inside it counts only the bytes before that frame.
  feedEach(chunk: Uint8Array, onFrame: (frame: Uint8Array) => void): void {
    const empty = this.head === this.tail;
    let buf: Uint8Array;
    let pos: number;
    let end: number;
    if (empty) {
      buf = chunk;
      pos = 0;
      end = chunk.length;
    } else {
      this.append(chunk);
      buf = this.buf;
      pos = this.head;
      end = this.tail;
    }
    try {
      for (;;) {
        const start = findStart(buf, pos, end);
        if (start < 0) {
          const next = end > pos && buf[end - 1] === SOF ? end - 1 : end;
          this.discarded += next - pos;
          pos = next;
          break;
        }
        this.discarded += start - pos;
        pos = start;
        if (end - pos < 4) break;
        const total = u16leAt(buf, pos + 2) + 8;
        if (total < MIN_FRAME || total > MAX_FRAME) {
          this.discarded += 1;
          pos += 1;
          continue;
        }
        if (end - pos < total) {
          // A damaged length would otherwise hold back every intact frame behind it until that many bytes came in.
          if (end - pos < BODY_OFFSET || isValidHeader(buf, pos)) break;
          this.discarded += 1;
          pos += 1;
          continue;
        }
        if (!isValidFrameRange(buf, pos, total)) {
          this.discarded += 1;
          pos += 1;
          continue;
        }
        const candidate = buf.slice(pos, pos + total);
        pos += total;
        onFrame(candidate);
      }
    } finally {
      if (empty) {
        this.head = 0;
        this.tail = 0;
        if (pos < end) this.append(chunk, pos);
      } else if (pos >= end) {
        this.head = 0;
        this.tail = 0;
      } else {
        this.head = pos;
      }
    }
  }
}
