import { concat, uint16At, uint32At } from './bytes';
import { crc32Range, crc8 } from './crc';
import { FrameError } from './framing';

/*
 * Frames of the WHOOP 4.0: `aa`, u16 size, CRC8 over the size, contents, CRC32 over the contents. The size counts the
 * CRC32 but not the first four bytes. Taken from two public descriptions and not checked on a band: docs/provenance.md.
 */

const SOF = 0xaa;
const HEADER = 4;
const CRC32_SIZE = 4;
const MIN_CONTENTS = 3;
const MIN_FRAME = HEADER + MIN_CONTENTS + CRC32_SIZE;
const MAX_FRAME = 4096;

function headerChecksOut(raw: Uint8Array, at: number): boolean {
  return crc8(raw.subarray(at + 1, at + 3)) === raw[at + 3];
}

function contentsCheckOut(raw: Uint8Array, start: number, end: number): boolean {
  return crc32Range(raw, start + HEADER, end - CRC32_SIZE) === uint32At(raw, end - CRC32_SIZE);
}

export function validateWhoop4Frame(raw: Uint8Array): void {
  if (raw.length < MIN_FRAME) throw new FrameError('too short');
  if (raw[0] !== SOF) throw new FrameError('no start marker');
  if (!headerChecksOut(raw, 0)) throw new FrameError('header CRC8 mismatch');
  const size = uint16At(raw, 1);
  if (size + HEADER !== raw.length) throw new FrameError(`length mismatch: declared ${size}, got ${raw.length - HEADER}`);
  if (!contentsCheckOut(raw, 0, raw.length)) throw new FrameError('contents CRC32 mismatch');
}

/** Builds a frame, for tests and a simulated band. Nothing in OpenHoop sends one: the 4.0 has no list of safe commands yet. */
export function wrapWhoop4Frame(contents: Uint8Array): Uint8Array {
  if (contents.length < MIN_CONTENTS) throw new FrameError('contents too short');
  const padded = (contents.length + 3) & ~3;
  const size = padded + CRC32_SIZE;
  if (size + HEADER > MAX_FRAME) throw new FrameError('contents too long');
  const out = new Uint8Array(HEADER + size);
  const view = new DataView(out.buffer);
  out[0] = SOF;
  view.setUint16(1, size, true);
  out[3] = crc8(out.subarray(1, 3));
  out.set(contents, HEADER);
  view.setUint32(HEADER + padded, crc32Range(out, HEADER, HEADER + padded), true);
  return out;
}

export class Whoop4Reassembler {
  private pending: Uint8Array = new Uint8Array(0);
  private discarded = 0;
  private failed = 0;

  get discardedBytes(): number {
    return this.discarded;
  }

  /** Frames with a good header whose contents failed the CRC32. One description says the band uses another CRC32: then this counts every frame. */
  get checksumFailures(): number {
    return this.failed;
  }

  feed(chunk: Uint8Array): Uint8Array[] {
    const buf = concat(this.pending, chunk);
    const frames: Uint8Array[] = [];
    let at = 0;
    while (at < buf.length) {
      if (buf[at] !== SOF) {
        at += 1;
        this.discarded += 1;
        continue;
      }
      if (buf.length - at < HEADER) break;
      const end = at + HEADER + uint16At(buf, at + 1);
      const plausible = end - at >= MIN_FRAME && end - at <= MAX_FRAME && headerChecksOut(buf, at);
      if (plausible && end > buf.length) break;
      if (plausible && contentsCheckOut(buf, at, end)) {
        frames.push(buf.slice(at, end));
        at = end;
        continue;
      }
      if (plausible) this.failed += 1;
      at += 1;
      this.discarded += 1;
    }
    this.pending = buf.slice(at);
    return frames;
  }
}
