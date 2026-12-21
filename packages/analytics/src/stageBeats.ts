import { cleanRrRelative } from './rr';
import { lowerBound } from './series';
import { dftPowers } from './spectrum';
import { nanSeries, seriesMedian, subtract, windowMean, windowMedian, windowSd, windowSum } from './stageWindows';
import type { Sample } from './types';

/**
 * Beat features of the sleep stage model, per 30-second epoch, from the band's beat intervals.
 *
 * Intervals are cleaned with the relative rule of rr.ts and placed in time with a running sum that is anchored again whenever it
 * leaves the second the band stamped them with, so a missed beat moves the later beats by at most a second or two. The spectrum of
 * the 2 Hz interval series over 64 seconds gives the power at breathing and slower rates, the breathing rate, how sharp its peak is
 * and how much it varies; the intervals themselves give SDNN, RMSSD and their ratio. Every measure is then expressed against its own
 * median and MAD of the night, so a constant difference between sensors or people cancels.
 */

const FS = 2;
const SPECTRUM_N = 128;
const SPECTRUM_MIN_VALUES = 103;
const EPOCH_STEPS = 60;
const EPOCH_S = 30;
const FREQ_COUNT = 37;
const FREQ_FROM_HZ = 0.04;
const FREQ_STEP_HZ = 0.01;
const HF_FROM = 11;
const LF_TO = 11;
const VLF_TO = 4;
const PEAK_BINS = 2;
const MAX_BEAT_GAP_S = 4;
const ANCHOR_EARLY_S = 1;
const ANCHOR_LATE_S = 2;
const ANCHOR_OFFSET_S = 0.5;
const MIN_STEP_S = 0.001;
const MIN_BEATS_PER_EPOCH = 10;
const MIN_BEAT_EPOCHS = 60;
const Z_CAP = 5;
const MAD_FLOOR = 1e-3;
const MAD_SCALE = 1.4826;
const BREATH_SD_OFFSET = 0.005;

export interface BeatList {
  second: number[];
  rr: number[];
}

type Columns = Map<string, Float64Array>;

interface SpectrumTables {
  hann: Float64Array;
  cos: Float64Array;
  sin: Float64Array;
  freq: Float64Array;
  freqSq: Float64Array;
  centredSquares: number;
}

let tables: SpectrumTables | null = null;

function spectrumTables(): SpectrumTables {
  if (tables !== null) return tables;
  const hann = new Float64Array(SPECTRUM_N);
  const cos = new Float64Array(FREQ_COUNT * SPECTRUM_N);
  const sin = new Float64Array(FREQ_COUNT * SPECTRUM_N);
  const freq = new Float64Array(FREQ_COUNT);
  const freqSq = new Float64Array(FREQ_COUNT);
  for (let f = 0; f < FREQ_COUNT; f++) {
    const hz = frequency(f);
    freq[f] = hz;
    freqSq[f] = hz * hz;
  }
  const centre = (SPECTRUM_N - 1) / 2;
  let centredSquares = 0;
  for (let n = 0; n < SPECTRUM_N; n++) {
    hann[n] = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / (SPECTRUM_N - 1));
    centredSquares += (n - centre) ** 2;
    for (let f = 0; f < FREQ_COUNT; f++) {
      const angle = (2 * Math.PI * (freq[f] as number) * n) / FS;
      cos[f * SPECTRUM_N + n] = Math.cos(angle);
      sin[f * SPECTRUM_N + n] = Math.sin(angle);
    }
  }
  tables = { hann, cos, sin, freq, freqSq, centredSquares };
  return tables;
}

function frequency(index: number): number {
  return Math.round((FREQ_FROM_HZ + index * FREQ_STEP_HZ) * 100) / 100;
}

export function beatList(rows: readonly Sample[], start: number, epochs: number): BeatList {
  const out: BeatList = { second: [], rr: [] };
  const end = start + epochs * EPOCH_S;
  for (let i = lowerBound(rows, start); i < rows.length; i++) {
    const row = rows[i];
    if (row === undefined || row.t >= end) break;
    const rr = row.rr;
    const relT = row.t - start;
    for (let j = 0; j < rr.length; j++) {
      const x = rr[j] as number;
      if (!Number.isFinite(x) || x <= 0) continue;
      out.second.push(relT);
      out.rr.push(x);
    }
  }
  return out;
}

function placeBeats(beats: BeatList): { times: Float64Array; joined: Uint8Array } {
  const n = beats.rr.length;
  const times = new Float64Array(n);
  const joined = new Uint8Array(n);
  const rrArr = beats.rr;
  const secArr = beats.second;
  let before = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < n; i++) {
    const second = secArr[i] as number;
    const t = before + (rrArr[i] as number) / 1000;
    const fits = t >= second - ANCHOR_EARLY_S && t <= second + ANCHOR_LATE_S;
    before = fits ? t : Math.max(second + ANCHOR_OFFSET_S, before + MIN_STEP_S);
    joined[i] = fits ? 1 : 0;
    times[i] = before;
  }
  return { times, joined };
}

function tachogram(times: Float64Array, rr: readonly number[], accepted: readonly boolean[], steps: number): Float64Array {
  const n = rr.length;
  let kept = 0;
  for (let i = 0; i < n; i++) if (accepted[i] === true) kept++;
  const out = nanSeries(steps);
  if (kept < MIN_BEATS_PER_EPOCH) return out;
  const t = new Float64Array(kept);
  const v = new Float64Array(kept);
  let p = 0;
  for (let i = 0; i < n; i++) {
    if (accepted[i] !== true) continue;
    t[p] = times[i] as number;
    v[p] = rr[i] as number;
    p++;
  }
  let next = 0;
  for (let i = 0; i < steps; i++) {
    const q = (i + 0.5) / FS;
    while (next < kept && (t[next] as number) < q) next++;
    if (next === 0 || next >= kept) continue;
    const t0 = t[next - 1] as number;
    const t1 = t[next] as number;
    if (t1 - t0 > MAX_BEAT_GAP_S) continue;
    const v0 = v[next - 1] as number;
    out[i] = v0 + (((v[next] as number) - v0) * (q - t0)) / (t1 - t0);
  }
  return out;
}

interface Spectra {
  hf: Float64Array;
  lf: Float64Array;
  lfhf: Float64Array;
  vlf: Float64Array;
  peak: Float64Array;
  entropy: Float64Array;
  breath: Float64Array;
}

function spectra(series: Float64Array, epochs: number, live: boolean): Spectra {
  const out: Spectra = {
    hf: nanSeries(epochs),
    lf: nanSeries(epochs),
    lfhf: nanSeries(epochs),
    vlf: nanSeries(epochs),
    peak: nanSeries(epochs),
    entropy: nanSeries(epochs),
    breath: nanSeries(epochs),
  };
  const tab = spectrumTables();
  const hann = tab.hann;
  const centre = (SPECTRUM_N - 1) / 2;
  const piece = new Float64Array(SPECTRUM_N);
  const power = new Float64Array(FREQ_COUNT);
  const breathScratch = new Float64Array(FREQ_COUNT);
  const seriesLen = series.length;
  for (let k = 0; k < epochs; k++) {
    const end = live ? (k + 1) * EPOCH_STEPS : k * EPOCH_STEPS + EPOCH_STEPS / 2 + SPECTRUM_N / 2;
    const startIdx = end - SPECTRUM_N;
    let count = 0;
    let sum = 0;
    for (let n = 0; n < SPECTRUM_N; n++) {
      const idx = startIdx + n;
      const v = idx >= 0 && idx < seriesLen ? (series[idx] as number) : Number.NaN;
      piece[n] = v;
      if (Number.isNaN(v)) continue;
      count++;
      sum += v;
    }
    if (count < SPECTRUM_MIN_VALUES) continue;
    const mean = sum / count;
    let slope = 0;
    for (let n = 0; n < SPECTRUM_N; n++) {
      const v = piece[n] as number;
      const d = Number.isNaN(v) ? 0 : v - mean;
      piece[n] = d;
      slope += (n - centre) * d;
    }
    slope /= tab.centredSquares;
    for (let n = 0; n < SPECTRUM_N; n++) piece[n] = ((piece[n] as number) - slope * (n - centre)) * (hann[n] as number);
    dftPowers(piece, tab.cos, tab.sin, FREQ_COUNT, power);
    summarise(power, tab, breathScratch, out, k);
  }
  return out;
}

function summarise(power: Float64Array, tab: SpectrumTables, breath: Float64Array, out: Spectra, k: number): void {
  let lf = 0;
  let vlf = 0;
  let hf = 0;
  let total = 0;
  let top = HF_FROM;
  let best = -1;
  const freqSq = tab.freqSq;
  for (let f = 0; f < FREQ_COUNT; f++) {
    const p = power[f] as number;
    if (f < LF_TO) {
      lf += p;
      if (f < VLF_TO) vlf += p;
      continue;
    }
    hf += p;
    const b = p * (freqSq[f] as number);
    breath[f] = b;
    total += b;
    if (b > best) {
      best = b;
      top = f;
    }
  }
  total += 1e-9;
  let near = 0;
  let entropy = 0;
  for (let f = HF_FROM; f < FREQ_COUNT; f++) {
    const b = breath[f] as number;
    const diff = f - top;
    if (diff >= -PEAK_BINS && diff <= PEAK_BINS) near += b;
    const share = b / total + 1e-12;
    entropy -= share * Math.log(share);
  }
  const logHf = Math.log(hf + 1);
  const logLf = Math.log(lf + 1);
  out.hf[k] = logHf;
  out.lf[k] = logLf;
  out.lfhf[k] = logLf - logHf;
  out.vlf[k] = Math.log(vlf + 1) - Math.log(lf + hf + 1);
  out.peak[k] = near / total;
  out.entropy[k] = entropy;
  out.breath[k] = tab.freq[top] as number;
}

/** The beat measures of every epoch before they are referenced to the night; null when the night has no beats. */
export function beatMeasures(beats: BeatList, epochs: number, live: boolean): Columns | null {
  if (beats.rr.length === 0) return null;
  const { accepted } = cleanRrRelative(beats.rr);
  const { times, joined } = placeBeats(beats);
  const spectrum = spectra(tachogram(times, beats.rr, accepted, epochs * EPOCH_STEPS), epochs, live);
  const n = new Float64Array(epochs);
  const sum = new Float64Array(epochs);
  const square = new Float64Array(epochs);
  const pairs = new Float64Array(epochs);
  const diff = new Float64Array(epochs);
  const rrArr = beats.rr;
  for (let i = 0; i < rrArr.length; i++) {
    const k = Math.floor((times[i] as number) / EPOCH_S);
    if (accepted[i] !== true || k < 0 || k >= epochs) continue;
    const rr = rrArr[i] as number;
    n[k] = (n[k] as number) + 1;
    sum[k] = (sum[k] as number) + rr;
    square[k] = (square[k] as number) + rr * rr;
    if (i === 0 || accepted[i - 1] !== true || joined[i] !== 1) continue;
    pairs[k] = (pairs[k] as number) + 1;
    const d = rr - (rrArr[i - 1] as number);
    diff[k] = (diff[k] as number) + d * d;
  }
  const out: Columns = new Map();
  for (const name of ['hf', 'lf', 'lfhf', 'vlf', 'peak', 'entropy'] as const) {
    for (const w of [2, 5, 15]) out.set(`${name}_${w}m`, windowMean(spectrum[name], w, live));
  }
  for (const w of [2, 5]) out.set(`breath_${w}m`, windowMedian(spectrum.breath, w, live));
  for (const w of [2, 5, 10]) {
    const sd = windowSd(spectrum.breath, w, live);
    for (let k = 0; k < epochs; k++) sd[k] = Math.log((sd[k] as number) + BREATH_SD_OFFSET);
    out.set(`breath_sd_${w}m`, sd);
  }
  for (const w of [2, 5]) {
    const need = MIN_BEATS_PER_EPOCH * (2 * w + 1);
    const beatsIn = windowSum(n, w, live);
    const pairsIn = windowSum(pairs, w, live);
    const sumWin = windowSum(sum, w, live);
    const sqWin = windowSum(square, w, live);
    const diffWin = windowSum(diff, w, live);
    const mean = new Float64Array(epochs);
    const sdnn = new Float64Array(epochs);
    const rmssd = new Float64Array(epochs);
    for (let k = 0; k < epochs; k++) {
      const bIn = beatsIn[k] as number;
      if (bIn >= need) {
        const m = (sumWin[k] as number) / bIn;
        mean[k] = m;
        const v = (sqWin[k] as number) / bIn - m * m;
        sdnn[k] = Math.log(Math.sqrt(v > 0 ? v : 0) + 1);
      } else {
        mean[k] = Number.NaN;
        sdnn[k] = Number.NaN;
      }
      const pIn = pairsIn[k] as number;
      rmssd[k] = pIn >= need ? Math.log(Math.sqrt((diffWin[k] as number) / pIn) + 1) : Number.NaN;
    }
    out.set(`sdnn_${w}m`, sdnn);
    out.set(`rmssd_${w}m`, rmssd);
    out.set(`ratio_${w}m`, subtract(sdnn, rmssd));
    out.set(`rr_${w}m`, mean);
  }
  return out;
}

/** Each measure against its own median and MAD over the epochs that have all of them; null when there are too few. */
export function beatFeatures(measures: Columns | null, epochs: number): Columns | null {
  if (measures === null) return null;
  const cols = [...measures.values()];
  const complete = new Uint8Array(epochs);
  let usable = 0;
  for (let k = 0; k < epochs; k++) {
    let ok = true;
    for (let c = 0; c < cols.length; c++) {
      if (!Number.isFinite((cols[c] as Float64Array)[k] as number)) {
        ok = false;
        break;
      }
    }
    if (ok) {
      complete[k] = 1;
      usable++;
    }
  }
  if (usable < MIN_BEAT_EPOCHS) return null;
  const out: Columns = new Map();
  const scratch = new Float64Array(usable);
  for (const [name, column] of measures) {
    let p = 0;
    for (let k = 0; k < epochs; k++) {
      if (complete[k] === 1) scratch[p++] = column[k] as number;
    }
    scratch.sort();
    const mid = usable >> 1;
    const middle = (usable & 1) === 1 ? (scratch[mid] as number) : ((scratch[mid - 1] as number) + (scratch[mid] as number)) / 2;
    for (let i = 0; i < usable; i++) scratch[i] = Math.abs((scratch[i] as number) - middle);
    scratch.sort();
    const mad = (usable & 1) === 1 ? (scratch[mid] as number) : ((scratch[mid - 1] as number) + (scratch[mid] as number)) / 2;
    const spread = Math.max(MAD_SCALE * mad, MAD_FLOOR);
    const normed = new Float64Array(epochs);
    for (let k = 0; k < epochs; k++) {
      if (complete[k] === 1) {
        const z = ((column[k] as number) - middle) / spread;
        normed[k] = z < -Z_CAP ? -Z_CAP : z > Z_CAP ? Z_CAP : z;
      } else {
        normed[k] = Number.NaN;
      }
    }
    out.set(name, normed);
  }
  return out;
}
