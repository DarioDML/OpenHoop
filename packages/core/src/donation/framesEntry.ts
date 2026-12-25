import { crc32 } from '@openhoop/protocol';
import type { AsyncFlateStreamHandler, ZipInputFile } from 'fflate';
import { ForkableDeflate } from './deflate';
import type { DayFrame } from './frames';

const LINE_START = Uint8Array.from('{"hex":"', (c) => c.charCodeAt(0));
const LINE_END = Uint8Array.from('"}\n', (c) => c.charCodeAt(0));
const HEX_DIGITS = Uint8Array.from('0123456789abcdef', (c) => c.charCodeAt(0));
/** The two digits of a byte, the first one in the low half. */
const HEX_PAIRS = Uint16Array.from({ length: 256 }, (_, byte) => (HEX_DIGITS[byte >> 4] ?? 0) | ((HEX_DIGITS[byte & 15] ?? 0) << 8));
const DEFLATED = 8;

/** The frames from `from` up to `to` as lines of `frames.jsonl`. */
export function frameLines(frames: readonly DayFrame[], from: number, to: number): Uint8Array {
  const batch = frames.slice(from, to);
  const out = new Uint8Array(batch.reduce((n, { frame }) => n + LINE_START.length + 2 * frame.length + LINE_END.length, 0));
  let at = 0;
  for (const { frame } of batch) {
    out.set(LINE_START, at);
    at += LINE_START.length;
    const length = frame.length;
    for (let i = 0; i < length; i += 1) {
      const pair = HEX_PAIRS[frame[i] ?? 0] ?? 0;
      out[at] = pair;
      out[at + 1] = pair >> 8;
      at += 2;
    }
    out.set(LINE_END, at);
    at += LINE_END.length;
  }
  return out;
}

/** The `frames.jsonl` of one part: deflated here, so that the zip file takes it as it is. */
export class FramesEntry implements ZipInputFile {
  readonly filename = 'frames.jsonl';
  readonly compression = DEFLATED;
  readonly flag = 0;
  size = 0;
  crc = 0;
  ondata?: AsyncFlateStreamHandler;
  private waiting: Uint8Array<ArrayBuffer>[] = [];
  private readonly deflate: ForkableDeflate;

  constructor(from?: FramesEntry) {
    const keep = (chunk: Uint8Array<ArrayBuffer>): void => {
      this.waiting.push(chunk);
    };
    this.deflate = from === undefined ? new ForkableDeflate(keep) : from.deflate.fork(keep);
    if (from === undefined) return;
    this.size = from.size;
    this.crc = from.crc;
  }

  push(lines: Uint8Array): void {
    this.size += lines.length;
    this.crc = crc32(lines, this.crc);
    this.deflate.push(lines);
  }

  /** The compressed size if nothing more came after this. */
  finishedSize(): number {
    const end = this.deflate.fork(() => undefined);
    end.finish();
    return end.size;
  }

  finish(): void {
    this.deflate.finish();
  }

  /** What has been compressed since the last call. */
  take(): Uint8Array<ArrayBuffer>[] {
    const chunks = this.waiting;
    this.waiting = [];
    return chunks;
  }
}
