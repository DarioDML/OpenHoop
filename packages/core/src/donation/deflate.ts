import { itemAt } from '@openhoop/protocol/guards';

/*
 * The streaming level 6 compressor of fflate 0.8.4, giving the same bytes for the same pushes, so a donation does not
 * change. It differs in three ways that fflate has no option for: the hash chains of a whole push are linked in one tight
 * loop, which costs much less on an engine without a JIT; a chain holds distances instead of positions; and a stream can be
 * forked, so that the size of a day and the part it opens come from one pass.
 *
 * Ported from fflate, under its licence:
 *
 * MIT License
 *
 * Copyright (c) 2026 Arjun Barrett
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

const WINDOW = 32_768;
const WINDOW_MASK = WINDOW - 1;
const FIRST_BUFFER = 3 * WINDOW;
const FLUSH_ABOVE = 8_191;
const NICE_LENGTH = 128;
const MAX_CHAIN = 128;
const MAX_LENGTH = 258;
const MAX_BLOCK_MATCHES = 7_000;
const MAX_BLOCK_SYMBOLS = 24_576;
const SYMBOL_ROOM = 25_000;
const LAST_BLOCK_REST = 423;
const STREAM_HASH_BITS = 20;
const LENGTH_SYMBOLS = 286;
const DISTANCE_SYMBOLS = 30;
const END_OF_BLOCK = 256;
const TREE_SENTINEL = 25_001;
const IS_MATCH = 1 << 28;

const LENGTH_EXTRA = Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0, 0, 0, 0);
const DISTANCE_EXTRA = Uint8Array.of(0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13, 0, 0);
const CODE_LENGTH_ORDER: readonly number[] = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** For every value: its code in the low five bits and what goes in the extra bits above them. */
function valueCodes(extraBits: Uint8Array, first: number): Int32Array {
  const starts: number[] = [first + 1];
  for (let code = 1; code < 31; code += 1) starts.push(itemAt(starts, code - 1) + (1 << itemAt(extraBits, code - 1)));
  const codes = new Int32Array(itemAt(starts, 30));
  for (let code = 1; code < 30; code += 1) {
    const start = itemAt(starts, code);
    for (let value = start; value < itemAt(starts, code + 1); value += 1) codes[value] = ((value - start) << 5) | code;
  }
  return codes;
}

const LENGTH_CODES = valueCodes(LENGTH_EXTRA, 2);
LENGTH_CODES[MAX_LENGTH] = 28;
const DISTANCE_CODES = valueCodes(DISTANCE_EXTRA, 0);

const FIXED_LITERAL_LENGTHS = Uint8Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8));
const FIXED_DISTANCE_LENGTHS = new Uint8Array(32).fill(5);

interface Leaf {
  symbol: number;
  weight: number;
}

interface Branch {
  symbol: -1;
  weight: number;
  left: TreeNode;
  right: TreeNode;
}

type TreeNode = Leaf | Branch;

function isBranch(node: TreeNode): node is Branch {
  return 'left' in node;
}

function assignDepths(node: TreeNode, lengths: Uint16Array, depth: number): number {
  if (isBranch(node)) return Math.max(assignDepths(node.left, lengths, depth + 1), assignDepths(node.right, lengths, depth + 1));
  lengths[node.symbol] = depth;
  return depth;
}

/** Code lengths of at most `maxBits`, from how often each symbol occurs. */
function codeLengths(counts: Uint16Array, maxBits: number): Uint8Array {
  const leaves: Leaf[] = [];
  counts.forEach((weight, symbol) => {
    if (weight !== 0) leaves.push({ symbol, weight });
  });
  const used = leaves.length;
  const only = leaves[0];
  if (only === undefined || used === 1) {
    const lengths = new Uint8Array((only?.symbol ?? 0) + 1);
    lengths[only?.symbol ?? 0] = 1;
    return lengths;
  }
  const nodes: TreeNode[] = [...leaves].sort((a, b) => a.weight - b.weight);
  nodes.push({ symbol: -1, weight: TREE_SENTINEL });
  const join = (left: TreeNode, right: TreeNode): Branch => ({ symbol: -1, weight: left.weight + right.weight, left, right });
  nodes[0] = join(itemAt(nodes, 0), itemAt(nodes, 1));
  let joined = 0;
  let end = 1;
  let next = 2;
  while (end !== used - 1) {
    const left = itemAt(nodes, itemAt(nodes, joined).weight < itemAt(nodes, next).weight ? joined++ : next++);
    const right = itemAt(nodes, joined !== end && itemAt(nodes, joined).weight < itemAt(nodes, next).weight ? joined++ : next++);
    nodes[end] = join(left, right);
    end += 1;
  }
  const lengths = new Uint16Array(itemAt(leaves, used - 1).symbol + 1);
  const deepest = assignDepths(itemAt(nodes, end - 1), lengths, 0);
  if (deepest > maxBits) limitDepths(leaves, lengths, deepest, maxBits);
  return new Uint8Array(lengths);
}

function limitDepths(leaves: Leaf[], lengths: Uint16Array, deepest: number, maxBits: number): void {
  const lengthOf = (leaf: Leaf): number => itemAt(lengths, leaf.symbol);
  const over = deepest - maxBits;
  const cost = 1 << over;
  const byLength = leaves.sort((a, b) => lengthOf(b) - lengthOf(a) || a.weight - b.weight);
  let debt = 0;
  let at = 0;
  for (; at < byLength.length; at += 1) {
    const leaf = itemAt(byLength, at);
    if (lengthOf(leaf) <= maxBits) break;
    debt += cost - (1 << (deepest - lengthOf(leaf)));
    lengths[leaf.symbol] = maxBits;
  }
  debt >>= over;
  while (debt > 0) {
    const leaf = itemAt(byLength, at);
    const length = lengthOf(leaf);
    if (length < maxBits) {
      debt -= 1 << (maxBits - length - 1);
      lengths[leaf.symbol] = length + 1;
    } else at += 1;
  }
  for (; at >= 0 && debt !== 0; at -= 1) {
    const leaf = itemAt(byLength, at);
    if (lengthOf(leaf) === maxBits) {
      lengths[leaf.symbol] = maxBits - 1;
      debt += 1;
    }
  }
}

function reversed(code: number, bits: number): number {
  let out = 0;
  for (let i = 0; i < bits; i += 1) out |= ((code >> i) & 1) << (bits - 1 - i);
  return out;
}

/** The canonical codes for these lengths, ready to write: the length above the 16 bits of the code. */
function packedCodes(lengths: Uint8Array): Int32Array {
  const perLength = new Uint16Array(17);
  for (const length of lengths) if (length > 0) perLength[length] = itemAt(perLength, length) + 1;
  const next = new Uint16Array(17);
  for (let bits = 2; bits < 17; bits += 1) next[bits] = (itemAt(next, bits - 1) + itemAt(perLength, bits - 1)) << 1;
  const codes = new Int32Array(lengths.length);
  lengths.forEach((length, symbol) => {
    if (length === 0) return;
    const code = itemAt(next, length);
    next[length] = code + 1;
    codes[symbol] = reversed(code, length) | (length << 16);
  });
  return codes;
}

/** A run of code lengths as deflate stores it: the symbol in the low five bits, its extra value, and above 12 the extra bits. */
function runLengths(lengths: Uint8Array): { runs: number[]; count: number } {
  let count = lengths.length;
  while (count > 1 && lengths[count - 1] === 0) count -= 1;
  const runs: number[] = [];
  let value = lengths[0] ?? 0;
  let run = 1;
  for (let i = 1; i <= count; i += 1) {
    const current = lengths[i];
    if (current === value && i !== count) {
      run += 1;
      continue;
    }
    if (value === 0 && run > 2) {
      for (; run > 138; run -= 138) runs.push(32_754);
      if (run > 2) {
        runs.push(run > 10 ? ((run - 11) << 5) | 28_690 : ((run - 3) << 5) | 12_305);
        run = 0;
      }
    } else if (run > 3) {
      runs.push(value);
      run -= 1;
      for (; run > 6; run -= 6) runs.push(8_304);
      if (run > 2) {
        runs.push(((run - 3) << 5) | 8_208);
        run = 0;
      }
    }
    for (; run > 0; run -= 1) runs.push(value);
    run = 1;
    value = current ?? 0;
  }
  return { runs, count };
}

function encodedBits(counts: Uint16Array, lengths: Uint8Array): number {
  let bits = 0;
  for (let i = 0; i < lengths.length; i += 1) bits += (counts[i] ?? 0) * (lengths[i] ?? 0);
  return bits;
}

const FIXED_LITERAL_CODES = packedCodes(FIXED_LITERAL_LENGTHS);
const FIXED_DISTANCE_CODES = packedCodes(FIXED_DISTANCE_LENGTHS);

function roomFor(bytes: number): number {
  return bytes + 5 * (1 + Math.ceil(bytes / MAX_BLOCK_MATCHES)) + 8;
}

export class ForkableDeflate {
  /** Bytes given out so far. */
  size = 0;
  private data = new Uint8Array(FIRST_BUFFER);
  /** For each position of `data`, how far back the previous one with the same hash is, modulo the window. */
  private back = new Uint16Array(FIRST_BUFFER);
  private head = new Uint16Array(1 << STREAM_HASH_BITS);
  private readonly symbols = new Int32Array(SYMBOL_ROOM);
  private readonly literalCounts = new Uint16Array(288);
  private readonly distanceCounts = new Uint16Array(32);
  private out = new Uint8Array(roomFor(FIRST_BUFFER));
  private outAt = 0;
  private held = 0;
  private heldBits = 0;
  private filled = 0;
  private linked = 0;
  private parsed = 0;
  /** fflate compresses nothing until its first buffer is full or the stream ends. */
  private streaming = false;

  constructor(private readonly emit: (chunk: Uint8Array<ArrayBuffer>) => void) {}

  /** A second stream that continues from here on its own. */
  fork(emit: (chunk: Uint8Array<ArrayBuffer>) => void): ForkableDeflate {
    const copy = new ForkableDeflate(emit);
    copy.size = this.size;
    copy.data = this.data.slice();
    copy.back = this.back.slice();
    copy.head = this.head.slice();
    copy.out = new Uint8Array(this.out.length);
    copy.held = this.held;
    copy.heldBits = this.heldBits;
    copy.filled = this.filled;
    copy.linked = this.linked;
    copy.parsed = this.parsed;
    copy.streaming = this.streaming;
    return copy;
  }

  push(chunk: Uint8Array): void {
    const wanted = this.filled + chunk.length;
    if (wanted > this.data.length) {
      if (wanted > 2 * this.data.length - WINDOW) this.grow(wanted & -WINDOW);
      const split = this.data.length - this.filled;
      this.data.set(chunk.subarray(0, split), this.filled);
      this.filled = this.data.length;
      this.compress(false);
      this.data.copyWithin(0, this.data.length - WINDOW);
      this.back.copyWithin(0, this.back.length - WINDOW);
      this.data.set(chunk.subarray(split), WINDOW);
      this.filled = chunk.length - split + WINDOW;
      this.linked = WINDOW - 2;
      this.parsed = WINDOW;
      this.streaming = true;
    } else {
      this.data.set(chunk, this.filled);
      this.filled = wanted;
    }
    if (this.streaming && this.filled > this.parsed + FLUSH_ABOVE) this.compress(false);
  }

  finish(): void {
    this.compress(true);
  }

  private grow(length: number): void {
    const data = new Uint8Array(length);
    data.set(this.data.subarray(0, this.filled));
    this.data = data;
    const back = new Uint16Array(length);
    back.set(this.back.subarray(0, this.filled));
    this.back = back;
    this.out = new Uint8Array(roomFor(length));
  }

  private compress(last: boolean): void {
    const hashBits = last ? Math.ceil(Math.max(8, Math.min(13, Math.log(this.data.length))) * 1.5) : STREAM_HASH_BITS;
    this.link(hashBits);
    this.parse(hashBits, last);
    this.linked = Math.max(0, this.filled - 2);
    this.parsed = this.filled;
    if (last) this.padToByte();
    const chunk = this.out.slice(0, this.outAt);
    this.outAt = 0;
    this.size += chunk.length;
    this.emit(chunk);
  }

  private link(hashBits: number): void {
    const { data, back, head } = this;
    const shift1 = Math.ceil(hashBits / 3);
    const shift2 = 2 * shift1;
    const mask = (1 << hashBits) - 1;
    const end = this.filled - 2;
    let b0 = data[this.linked] ?? 0;
    let b1 = data[this.linked + 1] ?? 0;
    for (let i = this.linked; i < end; i += 1) {
      const b2 = data[i + 2] ?? 0;
      const hash = (b0 ^ (b1 << shift1) ^ (b2 << shift2)) & mask;
      back[i] = (i - (head[hash] ?? 0)) & WINDOW_MASK;
      head[hash] = i;
      b0 = b1;
      b1 = b2;
    }
  }

  private parse(hashBits: number, last: boolean): void {
    const { data, back, symbols, literalCounts, distanceCounts, filled } = this;
    const shift1 = Math.ceil(hashBits / 3);
    const shift2 = 2 * shift1;
    const mask = (1 << hashBits) - 1;
    const end = filled - 2;
    let at = this.parsed;
    let blockStart = at;
    let count = 0;
    let matches = 0;
    let extraBits = 0;
    while (at < end) {
      const rest = filled - at;
      if ((matches > MAX_BLOCK_MATCHES || count > MAX_BLOCK_SYMBOLS) && (rest > LAST_BLOCK_REST || !last)) {
        this.writeBlock(count, extraBits, blockStart, at, false);
        count = 0;
        matches = 0;
        extraBits = 0;
        blockStart = at;
      }
      let length = 2;
      let distance = 0;
      const from = at - (back[at] ?? 0);
      if (
        from !== at &&
        ((((data[at] ?? 0) ^ (data[from] ?? 0)) ^ (((data[at + 1] ?? 0) ^ (data[from + 1] ?? 0)) << shift1) ^ (((data[at + 2] ?? 0) ^ (data[from + 2] ?? 0)) << shift2)) & mask) === 0
      ) {
        const enough = (rest < NICE_LENGTH ? rest : NICE_LENGTH) - 1;
        const longest = rest < MAX_LENGTH ? rest : MAX_LENGTH;
        const oldest = at < WINDOW_MASK ? 0 : at - WINDOW_MASK;
        let chain = MAX_CHAIN;
        // The chain is followed `offset` bytes into the match; `link` is where it is now.
        let offset = 0;
        let link = from;
        let lowest = oldest;
        let tail = length;
        let beyond = data[at + length];
        while (link >= lowest && --chain !== 0) {
          if (data[link + tail] === beyond) {
            const candidate = link - offset;
            let same = length - 1;
            while (same >= 0 && data[at + same] === data[candidate + same]) same -= 1;
            if (same < 0) {
              same = length + 1;
              while (same < longest && data[at + same] === data[candidate + same]) same += 1;
              length = same;
              distance = at - candidate;
              if (same > enough) break;
              beyond = data[at + same];
              // The chain of the rarest three bytes inside the match leads to the next candidate soonest.
              const reach = candidate + (distance < same - 2 ? distance : same - 2);
              let rarest = 0;
              for (let j = candidate; j < reach; j += 1) {
                const jump = back[j] ?? 0;
                if (jump > rarest) {
                  rarest = jump;
                  link = j;
                }
              }
              offset = link - candidate;
              lowest = oldest + offset;
              tail = same - offset;
            }
          }
          link -= back[link] ?? 0;
        }
      }
      if (distance !== 0) {
        const lengthCode = LENGTH_CODES[length] ?? 0;
        const distanceCode = DISTANCE_CODES[distance] ?? 0;
        symbols[count] = IS_MATCH | (lengthCode << 18) | distanceCode;
        const l = lengthCode & 31;
        const d = distanceCode & 31;
        extraBits += (LENGTH_EXTRA[l] ?? 0) + (DISTANCE_EXTRA[d] ?? 0);
        literalCounts[257 + l] = (literalCounts[257 + l] ?? 0) + 1;
        distanceCounts[d] = (distanceCounts[d] ?? 0) + 1;
        matches += 1;
        at += length;
      } else {
        const literal = data[at] ?? 0;
        symbols[count] = literal;
        literalCounts[literal] = (literalCounts[literal] ?? 0) + 1;
        at += 1;
      }
      count += 1;
    }
    for (; at < filled; at += 1) {
      const literal = data[at] ?? 0;
      symbols[count] = literal;
      literalCounts[literal] = (literalCounts[literal] ?? 0) + 1;
      count += 1;
    }
    this.writeBlock(count, extraBits, blockStart, at, last);
  }

  private writeBlock(count: number, extraBits: number, from: number, to: number, last: boolean): void {
    const { literalCounts, distanceCounts } = this;
    this.write(last ? 1 : 0, 1);
    literalCounts[END_OF_BLOCK] = itemAt(literalCounts, END_OF_BLOCK) + 1;
    const literalLengths = codeLengths(literalCounts, 15);
    const distanceLengths = codeLengths(distanceCounts, 15);
    const literalRuns = runLengths(literalLengths);
    const distanceRuns = runLengths(distanceLengths);
    const runs = [...literalRuns.runs, ...distanceRuns.runs];
    const runCounts = new Uint16Array(19);
    for (const run of runs) runCounts[run & 31] = itemAt(runCounts, run & 31) + 1;
    const runCodeLengths = codeLengths(runCounts, 7);
    let runCodes = 19;
    while (runCodes > 4 && (runCodeLengths[itemAt(CODE_LENGTH_ORDER, runCodes - 1)] ?? 0) === 0) runCodes -= 1;
    const storedBits = (to - from + 5) << 3;
    const fixedBits = encodedBits(literalCounts, FIXED_LITERAL_LENGTHS) + encodedBits(distanceCounts, FIXED_DISTANCE_LENGTHS) + extraBits;
    const dynamicBits =
      encodedBits(literalCounts, literalLengths) +
      encodedBits(distanceCounts, distanceLengths) +
      extraBits +
      14 +
      3 * runCodes +
      encodedBits(runCounts, runCodeLengths) +
      2 * itemAt(runCounts, 16) +
      3 * itemAt(runCounts, 17) +
      7 * itemAt(runCounts, 18);
    if (storedBits <= fixedBits && storedBits <= dynamicBits) this.writeStored(from, to);
    else if (dynamicBits < fixedBits) {
      this.write(2, 2);
      this.write(literalRuns.count - 257, 5);
      this.write(distanceRuns.count - 1, 5);
      this.write(runCodes - 4, 4);
      for (const symbol of CODE_LENGTH_ORDER.slice(0, runCodes)) this.write(runCodeLengths[symbol] ?? 0, 3);
      const codes = packedCodes(runCodeLengths);
      for (const run of runs) {
        const code = itemAt(codes, run & 31);
        this.write(code & 0xffff, code >> 16);
        if ((run & 31) > 15) this.write((run >> 5) & 127, run >> 12);
      }
      this.writeSymbols(count, packedCodes(literalLengths), packedCodes(distanceLengths));
    } else {
      this.write(1, 2);
      this.writeSymbols(count, FIXED_LITERAL_CODES, FIXED_DISTANCE_CODES);
    }
    literalCounts.fill(0, 0, LENGTH_SYMBOLS);
    distanceCounts.fill(0, 0, DISTANCE_SYMBOLS);
  }

  private write(value: number, bits: number): void {
    this.held |= value << this.heldBits;
    this.heldBits += bits;
    while (this.heldBits >= 8) {
      this.out[this.outAt++] = this.held;
      this.held >>>= 8;
      this.heldBits -= 8;
    }
  }

  private padToByte(): void {
    if (this.heldBits > 0) this.write(0, 8 - this.heldBits);
  }

  private writeStored(from: number, to: number): void {
    this.write(0, 2);
    this.padToByte();
    const length = to - from;
    for (const byte of [length, length >> 8, ~length, ~length >> 8]) this.write(byte & 0xff, 8);
    this.out.set(this.data.subarray(from, to), this.outAt);
    this.outAt += length;
  }

  private writeSymbols(count: number, literalCodes: Int32Array, distanceCodes: Int32Array): void {
    const { symbols, out } = this;
    let { outAt, held, heldBits } = this;
    for (let i = 0; i < count; i += 1) {
      const symbol = symbols[i] ?? 0;
      let code = literalCodes[symbol > 255 ? ((symbol >> 18) & 31) + 257 : symbol] ?? 0;
      held |= (code & 0xffff) << heldBits;
      heldBits += code >> 16;
      if (heldBits > 15) {
        out[outAt] = held;
        out[outAt + 1] = held >> 8;
        outAt += 2;
        held >>>= 16;
        heldBits -= 16;
      }
      if (symbol < 256) continue;
      held |= ((symbol >> 23) & 31) << heldBits;
      heldBits += LENGTH_EXTRA[(symbol >> 18) & 31] ?? 0;
      if (heldBits > 15) {
        out[outAt] = held;
        out[outAt + 1] = held >> 8;
        outAt += 2;
        held >>>= 16;
        heldBits -= 16;
      }
      const distance = symbol & 31;
      code = distanceCodes[distance] ?? 0;
      held |= (code & 0xffff) << heldBits;
      heldBits += code >> 16;
      if (heldBits > 15) {
        out[outAt] = held;
        out[outAt + 1] = held >> 8;
        outAt += 2;
        held >>>= 16;
        heldBits -= 16;
      }
      held |= ((symbol >> 5) & 8_191) << heldBits;
      heldBits += DISTANCE_EXTRA[distance] ?? 0;
      if (heldBits > 15) {
        out[outAt] = held;
        out[outAt + 1] = held >> 8;
        outAt += 2;
        held >>>= 16;
        heldBits -= 16;
      }
    }
    this.outAt = outAt;
    this.held = held;
    this.heldBits = heldBits;
    const end = itemAt(literalCodes, END_OF_BLOCK);
    this.write(end & 0xffff, end >> 16);
  }
}
