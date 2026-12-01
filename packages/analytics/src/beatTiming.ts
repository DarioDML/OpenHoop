import { RR_MAX_STEP_MS, cleanRrRelative, inRrRange } from './rr';
import type { Sample } from './types';

export const BEAT_TIMING_BLOCK_S = 300;
export const BEAT_TIMING_SEGMENT = 64;
export const BEAT_TIMING_MIN_SEGMENTS = 4;
export const BEAT_TIMING_MIN_BLOCKS = 6;
export const BEAT_TIMING_MAX_ACF = -0.35;
export const BEAT_TIMING_MIN_PEAK = 4;
export const BEAT_TIMING_BAND_FROM = 0.1;
const MAX_SILENCE_S = 2;

export interface BeatTiming {
  acf1: number;
  peakRatio: number;
  noisy: boolean;
}

export type BeatRuns = (rrMs: readonly number[]) => number[][];

function splitRuns(rrMs: readonly number[], joins: (i: number) => boolean): number[][] {
  const runs: number[][] = [];
  let run: number[] = [];
  const close = (): void => {
    if (run.length > 2) runs.push(run);
    run = [];
  };
  rrMs.forEach((x, i) => {
    if (!joins(i)) close();
    if (inRrRange(x)) run.push(x);
    else close();
  });
  close();
  return runs;
}

/** The beats the step rule scores: a step of 200 ms or more is not a difference it uses. */
export const stepRuns: BeatRuns = (rrMs) =>
  splitRuns(rrMs, (i) => i === 0 || Math.abs((rrMs[i] ?? 0) - (rrMs[i - 1] ?? 0)) < RR_MAX_STEP_MS);

/** The beats the stricter cleaning scores. */
export const relativeRuns: BeatRuns = (rrMs) => {
  const { accepted } = cleanRrRelative(rrMs);
  return splitRuns(rrMs.map((x, i) => (accepted[i] === true ? x : Number.NaN)), () => true);
};

function differenceAcf1(runs: readonly (readonly number[])[]): number | null {
  let count = 0;
  let sum = 0;
  for (const run of runs) {
    sum += (run[run.length - 1] ?? 0) - (run[0] ?? 0);
    count += run.length - 1;
  }
  if (count === 0) return null;
  const mean = sum / count;
  let variance = 0;
  let covariance = 0;
  for (const run of runs) {
    let prev: number | null = null;
    for (let i = 1; i < run.length; i++) {
      const d = (run[i] ?? 0) - (run[i - 1] ?? 0) - mean;
      variance += d * d;
      if (prev !== null) covariance += d * prev;
      prev = d;
    }
  }
  return variance > 0 ? covariance / variance : null;
}

const N = BEAT_TIMING_SEGMENT;
const WINDOW = Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
const COS = Array.from({ length: N }, (_, i) => Math.cos((2 * Math.PI * i) / N));
const SIN = Array.from({ length: N }, (_, i) => Math.sin((2 * Math.PI * i) / N));
const FIRST_BIN = Math.ceil(BEAT_TIMING_BAND_FROM * N);
const LAST_BIN = N / 2;

function addSegment(run: readonly number[], from: number, power: Float64Array): void {
  const centre = (N - 1) / 2;
  let mean = 0;
  for (let i = 0; i < N; i++) mean += (run[from + i] ?? 0) / N;
  let slope = 0;
  let spread = 0;
  for (let i = 0; i < N; i++) {
    slope += (i - centre) * (run[from + i] ?? 0);
    spread += (i - centre) ** 2;
  }
  slope /= spread;
  const x = WINDOW.map((w, i) => w * ((run[from + i] ?? 0) - mean - slope * (i - centre)));
  for (let k = FIRST_BIN; k <= LAST_BIN; k++) {
    let re = 0;
    let im = 0;
    for (let i = 0; i < N; i++) {
      re += (x[i] ?? 0) * (COS[(k * i) % N] ?? 0);
      im += (x[i] ?? 0) * (SIN[(k * i) % N] ?? 0);
    }
    power[k] = (power[k] ?? 0) + re * re + im * im;
  }
}

function peakToMedian(runs: readonly (readonly number[])[]): number | null {
  const power = new Float64Array(LAST_BIN + 1);
  let segments = 0;
  for (const run of runs) {
    for (let from = 0; from + N <= run.length; from += N / 2) {
      addSegment(run, from, power);
      segments++;
    }
  }
  if (segments < BEAT_TIMING_MIN_SEGMENTS) return null;
  const band = Array.from(power.subarray(FIRST_BIN)).sort((a, b) => a - b);
  const middle = band[band.length >> 1] ?? 0;
  const peak = band[band.length - 1] ?? 0;
  return middle > 0 ? peak / middle : null;
}

export function beatTiming(runs: readonly (readonly number[])[]): BeatTiming | null {
  const acf1 = differenceAcf1(runs);
  if (acf1 === null) return null;
  const peakRatio = peakToMedian(runs);
  if (peakRatio === null) return null;
  return { acf1, peakRatio, noisy: acf1 < BEAT_TIMING_MAX_ACF && peakRatio < BEAT_TIMING_MIN_PEAK };
}

function blocks(slice: readonly Sample[]): number[][][] {
  const out = new Map<number, number[][]>();
  const origin = slice[0]?.t ?? 0;
  let last = Number.NEGATIVE_INFINITY;
  for (const s of slice) {
    if (s.rr.length === 0) continue;
    const index = Math.floor((s.t - origin) / BEAT_TIMING_BLOCK_S);
    const stretches = out.get(index) ?? [];
    const current = stretches[stretches.length - 1];
    if (current === undefined || s.t - last > MAX_SILENCE_S) stretches.push([...s.rr]);
    else current.push(...s.rr);
    out.set(index, stretches);
    last = s.t;
  }
  return [...out.values()];
}

/**
 * Whether the successive differences of a night are beat-timing error rather than heart rhythm.
 *
 * Independent errors make the differences alternate: their lag-1 autocorrelation is -0.5 when the error sits in the
 * intervals and -2/3 when it sits in the beat times, whatever its size. Breathing at a slow heart rate can look the
 * same (a rhythm of f cycles per beat gives cos 2 pi f), but it stands out as a line in the spectrum of the intervals,
 * where errors are flat or rise slowly. Each 5-minute block is judged on the beats the calculation scores, so a noisy
 * stretch or a drifting breathing rate does not speak for the night. A night is noisy when most of its blocks are.
 * Blocks with too few clean stretches are not judged, and without enough judged blocks nothing is held back.
 */
export function noisyBeatTiming(slices: readonly (readonly Sample[])[], runsOf: BeatRuns): boolean {
  let judged = 0;
  let noisy = 0;
  for (const slice of slices) {
    for (const stretches of blocks(slice)) {
      const timing = beatTiming(stretches.flatMap((rr) => runsOf(rr)));
      if (timing === null) continue;
      judged++;
      if (timing.noisy) noisy++;
    }
  }
  return judged >= BEAT_TIMING_MIN_BLOCKS && noisy > judged / 2;
}
