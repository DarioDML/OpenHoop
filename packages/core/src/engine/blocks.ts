import type { Sample } from '@openhoop/analytics';

export const BLOCK_S = 3_600;

export interface Block {
  samples: Sample[];
  chunks: (number | null)[];
}

export interface Span {
  from: number;
  to: number;
}

export interface Loaded {
  samples: Sample[];
  chunkIds: number[];
}

export interface BlockRun {
  first: number;
  last: number;
}

/** The readings of a run, held per hour so neighbouring days share them. Spans are cut to the first and last reading. */
export class SampleBlocks {
  private readonly blocks = new Map<number, Block>();
  private readonly first: number;
  private readonly last: number;

  constructor(first: number, last: number) {
    this.first = first;
    this.last = last;
  }

  /** The hours of a span that are not held yet, as runs of neighbouring blocks. */
  missing(span: Span): BlockRun[] {
    const range = this.range(span);
    const runs: BlockRun[] = [];
    if (range === null) return runs;
    let open: BlockRun | null = null;
    for (let index = range.first; index <= range.last; index++) {
      if (this.blocks.has(index)) {
        open = null;
      } else if (open === null) {
        open = { first: index, last: index };
        runs.push(open);
      } else {
        open.last = index;
      }
    }
    return runs;
  }

  set(index: number, block: Block): void {
    this.blocks.set(index, block);
  }

  fill(samples: readonly Sample[]): void {
    for (const sample of samples) {
      const index = Math.floor(sample.t / BLOCK_S);
      let block = this.blocks.get(index);
      if (block === undefined) {
        block = { samples: [], chunks: [] };
        this.blocks.set(index, block);
      }
      block.samples.push(sample);
      block.chunks.push(null);
    }
  }

  read(span: Span, collectChunks = true): Loaded {
    const samples: Sample[] = [];
    const range = this.range(span);
    if (range === null) return { samples, chunkIds: [] };
    const { start, end } = range;
    const chunkIds = collectChunks ? new Set<number>() : null;
    let lastChunk: number | null = null;
    for (let index = range.first; index <= range.last; index++) {
      const block = this.blocks.get(index);
      if (block === undefined || block.samples.length === 0) continue;
      const bs = block.samples;
      const bc = block.chunks;
      const whole = (bs[0]?.t ?? -Infinity) >= start && (bs[bs.length - 1]?.t ?? Infinity) < end;
      for (let i = 0; i < bs.length; i++) {
        const sample = bs[i];
        if (sample === undefined || (!whole && (sample.t < start || sample.t >= end))) continue;
        samples.push(sample);
        if (chunkIds === null) continue;
        const chunk = bc[i];
        if (chunk !== null && chunk !== undefined && chunk !== lastChunk) {
          lastChunk = chunk;
          chunkIds.add(chunk);
        }
      }
    }
    return { samples, chunkIds: chunkIds === null ? [] : [...chunkIds] };
  }

  evictBefore(unixS: number): void {
    const limit = Math.floor(unixS / BLOCK_S);
    for (const index of this.blocks.keys()) if (index < limit) this.blocks.delete(index);
  }

  private range(span: Span): { start: number; end: number; first: number; last: number } | null {
    const start = Math.max(span.from, this.first);
    const end = Math.min(span.to, this.last + 1);
    if (start >= end) return null;
    return { start, end, first: Math.floor(start / BLOCK_S), last: Math.floor((end - 1) / BLOCK_S) };
  }
}
