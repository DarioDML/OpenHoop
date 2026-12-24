import { uint16At } from './bytes';
import { crc16ModbusRange, crc32Range } from './crc';
import { uint16Unchecked, uint32Unchecked } from './uncheckedReads';

// Bound here for the same reason as in records.ts; the unchecked reads are used only once a frame's whole length is known to be there.
const u16 = uint16Unchecked;
const u32 = uint32Unchecked;
const crc16 = crc16ModbusRange;
const crc32 = crc32Range;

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

function isValidHeader(raw: Uint8Array, offset: number): boolean {
  return crc16(raw, offset, offset + 6) === u16(raw, offset + 6);
}

function isValidFrameRange(raw: Uint8Array, offset: number, length: number): boolean {
  if (length < MIN_FRAME || offset + length > raw.length) return false;
  if (raw[offset] !== SOF || raw[offset + 1] !== FORMAT1) return false;
  const declared = u16(raw, offset + 2);
  if (declared + 8 !== length) return false;
  if ((declared - 4) % 4 !== 0) return false;
  if (!isValidHeader(raw, offset)) return false;
  return crc32(raw, offset + BODY_OFFSET, offset + length - 4) === u32(raw, offset + length - 4);
}

export function validateFrame(raw: Uint8Array): void {
  if (raw.length < MIN_FRAME) throw new FrameError('too short');
  if (raw[0] !== SOF || raw[1] !== FORMAT1) throw new FrameError('not a format-1 frame');
  const declared = u16(raw, 2);
  if (declared + 8 !== raw.length) {
    throw new FrameError(`length mismatch: declared ${declared}, got ${raw.length - 8}`);
  }
  if ((declared - 4) % 4 !== 0) throw new FrameError('body not 4-aligned');
  if (crc16(raw, 0, 6) !== u16(raw, 6)) throw new FrameError('header CRC16 mismatch');
  if (crc32(raw, BODY_OFFSET, raw.length - 4) !== u32(raw, raw.length - 4)) {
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
        const total = uint16At(buf, pos + 2) + 8;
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
