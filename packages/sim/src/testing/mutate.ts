import type { SeededRandom } from './random';

export const DAMAGE_KINDS = ['truncate', 'flipBits', 'headerCrc', 'bodyCrc', 'length'] as const;
export type DamageKind = (typeof DAMAGE_KINDS)[number];

const LENGTH_OFFSET = 2;
const HEADER_CRC_OFFSET = 6;
const CRC32_LENGTH = 4;

function flip(frame: Uint8Array, at: number, mask: number): void {
  frame[at] = (frame[at] ?? 0) ^ mask;
}

function flipOneByte(frame: Uint8Array, from: number, length: number, random: SeededRandom): Uint8Array {
  const out = frame.slice();
  flip(out, from + random.int(0, length - 1), random.int(1, 255));
  return out;
}

/** A damaged copy that can never pass for the frame it came from. */
export function damage(frame: Uint8Array, kind: DamageKind, random: SeededRandom): Uint8Array {
  switch (kind) {
    case 'truncate':
      return frame.slice(0, random.int(1, frame.length - 1));
    case 'flipBits': {
      const out = frame.slice();
      const bits = new Set(Array.from({ length: random.int(1, 6) }, () => random.int(0, frame.length * 8 - 1)));
      for (const bit of bits) flip(out, bit >> 3, 1 << (bit & 7));
      return out;
    }
    case 'headerCrc':
      return flipOneByte(frame, HEADER_CRC_OFFSET, 2, random);
    case 'bodyCrc':
      return flipOneByte(frame, frame.length - CRC32_LENGTH, CRC32_LENGTH, random);
    case 'length':
      return flipOneByte(frame, LENGTH_OFFSET, 2, random);
  }
}

/** Random bytes, half of them dressed up as the start of a frame with an invented length. */
export function garbage(random: SeededRandom, maxLength = 40): Uint8Array {
  const out = random.bytes(random.int(1, maxLength));
  if (out.length >= 4 && random.chance(0.5)) {
    out[0] = 0xaa;
    out[1] = 0x01;
    out[3] = random.int(0, 0x0f);
  }
  return out;
}

export type Splitter = 'whole' | 'oneByte' | 'smallMtu' | 'mtu' | 'random';
export const SPLITTERS = ['whole', 'oneByte', 'smallMtu', 'mtu', 'random'] as const satisfies readonly Splitter[];

const SMALL_MTU_PAYLOAD = 20;
const MTU_PAYLOAD = 244;

export function split(bytes: Uint8Array, how: Splitter, random: SeededRandom): Uint8Array[] {
  if (how === 'whole' || bytes.length === 0) return [bytes];
  const out: Uint8Array[] = [];
  for (let at = 0; at < bytes.length; ) {
    const size = how === 'oneByte' ? 1 : how === 'smallMtu' ? SMALL_MTU_PAYLOAD : how === 'mtu' ? MTU_PAYLOAD : random.int(1, 300);
    out.push(bytes.slice(at, at + size));
    at += size;
  }
  return out;
}
