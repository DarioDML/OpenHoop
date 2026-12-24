import { itemAt, noItem } from './guards';
import { RR_MAX_STEP_MS, cleanRrRelative, inRrRange } from './rr';
import type { Sample } from './types';

export const BEAT_TIMING_TILE_S = 300;
export const BEAT_TIMING_SEGMENT = 64;
export const BEAT_TIMING_MIN_SEGMENTS = 4;
export const BEAT_TIMING_MIN_TILES = 6;
export const BEAT_TIMING_MAX_ACF = -0.35;
export const BEAT_TIMING_MIN_PEAK = 4;
export const BEAT_TIMING_BAND_FROM = 0.1;
const MAX_SILENCE_S = 2;
export const BEAT_TIMING_MAX_FILLED = 0.2;
const STEP_BRIDGE = 2;
const RELATIVE_BRIDGE = 5;

export interface BeatTiming {
  acf1: number;
  peakRatio: number;
  noisy: boolean;
}

/** Consecutive beats. A beat that is not kept was dropped and is filled in by interpolation, for the spectrum only. */
export interface BeatRun {
  rr: number[];
  kept: boolean[];
}

export type BeatRuns = (rrMs: readonly number[]) => BeatRun[];

class RunBuilder {
  readonly runs: BeatRun[] = [];
  private run: BeatRun = { rr: [], kept: [] };
  private dropped = 0;

  constructor(private readonly bridge: number) {}

  last(): number | null {
    return this.run.rr[this.run.rr.length - 1] ?? null;
  }

  add(x: number): void {
    const last = this.last();
    if (last !== null) {
      for (let i = 1; i <= this.dropped; i++) {
        this.run.rr.push(last + ((x - last) * i) / (this.dropped + 1));
        this.run.kept.push(false);
      }
    }
    this.dropped = 0;
    this.run.rr.push(x);
    this.run.kept.push(true);
  }

  drop(): void {
    this.dropped++;
    if (this.dropped > this.bridge) this.close();
  }

  close(): void {
    if (this.run.rr.length > 2) this.runs.push(this.run);
    this.run = { rr: [], kept: [] };
    this.dropped = 0;
  }
}

/** The beats the step rule scores: a beat 200 ms or more from the last one is left out. */
export const stepRuns: BeatRuns = (rrMs) => {
  const builder = new RunBuilder(STEP_BRIDGE);
  for (const x of rrMs) {
    const last = builder.last();
    if (inRrRange(x) && (last === null || Math.abs(x - last) < RR_MAX_STEP_MS)) builder.add(x);
    else builder.drop();
  }
  builder.close();
  return builder.runs;
};

/** The beats the stricter cleaning scores. */
export const relativeRuns: BeatRuns = (rrMs) => {
  const { accepted } = cleanRrRelative(rrMs);
  const builder = new RunBuilder(RELATIVE_BRIDGE);
  rrMs.forEach((x, i) => {
    if (accepted[i] === true) builder.add(x);
    else builder.drop();
  });
  builder.close();
  return builder.runs;
};

function differenceAcf1(runs: readonly BeatRun[]): number | null {
  const series: (number | null)[] = [];
  let count = 0;
  let sum = 0;
  for (const { rr, kept } of runs) {
    series.push(null);
    for (let i = 1; i < rr.length; i++) {
      if (kept[i] !== true || kept[i - 1] !== true) {
        series.push(null);
        continue;
      }
      const d = (rr[i] ?? 0) - (rr[i - 1] ?? 0);
      series.push(d);
      count++;
      sum += d;
    }
  }
  if (count === 0) return null;
  const mean = sum / count;
  let variance = 0;
  let covariance = 0;
  let prev: number | null = null;
  for (const raw of series) {
    const d = raw === null ? null : raw - mean;
    if (d !== null) {
      variance += d * d;
      if (prev !== null) covariance += d * prev;
    }
    prev = d;
  }
  return variance > 0 ? covariance / variance : null;
}

const N = BEAT_TIMING_SEGMENT;
const CENTRE = (N - 1) / 2;
const WINDOW = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
const COS = Float64Array.from({ length: N }, (_, i) => Math.cos((2 * Math.PI * i) / N));
const SIN = Float64Array.from({ length: N }, (_, i) => Math.sin((2 * Math.PI * i) / N));
const FIRST_BIN = Math.ceil(BEAT_TIMING_BAND_FROM * N);
const LAST_BIN = N / 2;
const BIN_COUNT = LAST_BIN - FIRST_BIN + 1;
const SPREAD: number = (() => {
  let s = 0;
  for (let i = 0; i < N; i++) s += (i - CENTRE) ** 2;
  return s;
})();
const BIN_COS: Float64Array = (() => {
  const out = new Float64Array(BIN_COUNT * N);
  for (let b = 0; b < BIN_COUNT; b++) {
    const k = FIRST_BIN + b;
    const off = b * N;
    for (let i = 0; i < N; i++) out[off + i] = itemAt(COS, (k * i) % N);
  }
  return out;
})();
const BIN_SIN: Float64Array = (() => {
  const out = new Float64Array(BIN_COUNT * N);
  for (let b = 0; b < BIN_COUNT; b++) {
    const k = FIRST_BIN + b;
    const off = b * N;
    for (let i = 0; i < N; i++) out[off + i] = itemAt(SIN, (k * i) % N);
  }
  return out;
})();
const SEG_X = new Float64Array(N);

/** Takes the bins two at a time (there are 26), which halves the passes over the segment. */
function addSegment(run: readonly number[], from: number, power: Float64Array): void {
  let mean = 0;
  let slope = 0;
  for (let i = 0; i < N; i++) {
    const x = run[from + i];
    if (x === undefined) throw noItem(from + i, run.length);
    mean += x / N;
    slope += (i - CENTRE) * x;
  }
  slope /= SPREAD;
  for (let i = 0; i < N; i++) {
    const w = WINDOW[i];
    const x = run[from + i];
    if (w === undefined || x === undefined) throw noItem(from + i, run.length);
    SEG_X[i] = w * (x - mean - slope * (i - CENTRE));
  }
  for (let b = 0; b < BIN_COUNT; b += 2) {
    let re = 0;
    let im = 0;
    let nextRe = 0;
    let nextIm = 0;
    let at = b * N;
    for (let i = 0; i < N; i++, at++) {
      const xv = SEG_X[i];
      const c = BIN_COS[at];
      const s = BIN_SIN[at];
      const nextC = BIN_COS[at + N];
      const nextS = BIN_SIN[at + N];
      if (xv === undefined || c === undefined || s === undefined || nextC === undefined || nextS === undefined) throw noItem(at + N, BIN_COS.length);
      re += xv * c;
      im += xv * s;
      nextRe += xv * nextC;
      nextIm += xv * nextS;
    }
    const k = FIRST_BIN + b;
    power[k] = itemAt(power, k) + re * re + im * im;
    power[k + 1] = itemAt(power, k + 1) + nextRe * nextRe + nextIm * nextIm;
  }
}

function peakToMedian(runs: readonly BeatRun[]): number | null {
  const power = new Float64Array(LAST_BIN + 1);
  let segments = 0;
  for (const { rr } of runs) {
    for (let from = 0; from + N <= rr.length; from += N / 2) {
      addSegment(rr, from, power);
      segments++;
    }
  }
  if (segments < BEAT_TIMING_MIN_SEGMENTS) return null;
  const band = power.slice(FIRST_BIN).sort();
  const middle = band[band.length >> 1] ?? 0;
  const peak = band[band.length - 1] ?? 0;
  return middle > 0 ? peak / middle : null;
}

function filledShare(runs: readonly BeatRun[]): number {
  let filled = 0;
  let total = 0;
  for (const { kept } of runs) {
    total += kept.length;
    for (const k of kept) if (!k) filled++;
  }
  return total > 0 ? filled / total : 1;
}

export function beatTiming(runs: readonly BeatRun[]): BeatTiming | null {
  if (filledShare(runs) > BEAT_TIMING_MAX_FILLED) return null;
  const acf1 = differenceAcf1(runs);
  if (acf1 === null) return null;
  const peakRatio = peakToMedian(runs);
  if (peakRatio === null) return null;
  return { acf1, peakRatio, noisy: acf1 < BEAT_TIMING_MAX_ACF && peakRatio < BEAT_TIMING_MIN_PEAK };
}

function stretches(samples: readonly Sample[]): number[][] {
  const out: number[][] = [];
  let last = Number.NEGATIVE_INFINITY;
  for (const s of samples) {
    if (s.rr.length === 0) continue;
    const current = out[out.length - 1];
    if (current === undefined || s.t - last > MAX_SILENCE_S) out.push([...s.rr]);
    else current.push(...s.rr);
    last = s.t;
  }
  return out;
}

export function noisyBeatTiming(tiles: readonly (readonly Sample[])[]): boolean {
  const total = tiles.length;
  if (total < BEAT_TIMING_MIN_TILES) return false;
  const needed = total / 2;
  let noisyCount = 0;
  for (let i = 0; i < total; i++) {
    const remaining = total - i;
    if (noisyCount + remaining <= needed) return false;
    const parts = stretches(itemAt(tiles, i));
    const step = parts.flatMap((rr) => stepRuns(rr));
    if (beatTiming(step)?.noisy !== true) continue;
    const rel = parts.flatMap((rr) => relativeRuns(rr));
    if (beatTiming(rel)?.noisy === true) {
      noisyCount++;
      if (noisyCount > needed) return true;
    }
  }
  return noisyCount > needed;
}
