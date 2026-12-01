import { cleanRrRelative } from './rr';

export const BEAT_TIMING_SEGMENT = 64;
export const BEAT_TIMING_MIN_SEGMENTS = 20;
export const BEAT_TIMING_MAX_ACF = -0.35;
export const BEAT_TIMING_MIN_PEAK = 3;
export const BEAT_TIMING_BAND_FROM = 0.1;

export interface BeatTiming {
  acf1: number;
  peakRatio: number;
  noisy: boolean;
}

function acceptedRuns(rrMs: readonly number[]): number[][] {
  const { accepted } = cleanRrRelative(rrMs);
  const runs: number[][] = [];
  let run: number[] = [];
  rrMs.forEach((x, i) => {
    if (accepted[i] === true) {
      run.push(x);
      return;
    }
    if (run.length > 2) runs.push(run);
    run = [];
  });
  if (run.length > 2) runs.push(run);
  return runs;
}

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

/**
 * Whether a night's successive differences are beat-timing error rather than heart rhythm.
 *
 * Independent errors make the differences alternate: their lag-1 autocorrelation is -0.5 when the error sits in the
 * intervals and -2/3 when it sits in the beat times, whatever its size. Breathing at a slow heart rate can look the
 * same (a rhythm of f cycles per beat gives cos 2 pi f), but it stands out as a line in the spectrum of the intervals,
 * where errors are flat or rise slowly. A night is noisy only when the differences alternate and no line stands out.
 * Null: too few clean stretches to judge, and then nothing is held back.
 */
export function beatTiming(stretches: readonly (readonly number[])[]): BeatTiming | null {
  const runs = stretches.flatMap((rr) => acceptedRuns(rr));
  const acf1 = differenceAcf1(runs);
  const peakRatio = peakToMedian(runs);
  if (acf1 === null || peakRatio === null) return null;
  return { acf1, peakRatio, noisy: acf1 < BEAT_TIMING_MAX_ACF && peakRatio < BEAT_TIMING_MIN_PEAK };
}
