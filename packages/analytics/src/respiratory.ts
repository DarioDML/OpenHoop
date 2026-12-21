import { cleanRr, cleanRrRelative } from './rr';
import { dftPowers } from './spectrum';
import { median, nightGuard, nightSeconds, periodSlices, sortedUnique } from './series';
import { ALGO, CANDIDATE_ALGO, fail, succeed } from './types';
import type { Night, Outcome, Sample } from './types';

export const RESP_WINDOW_S = 60;
export const RESP_MIN_WINDOWS = 20;
export const RESP_MIN_COVERAGE = 0.5;
export const RESP_MIN_PEAK_FRACTION = 0.1;

export interface RespiratoryWindow {
  startS: number;
  endS: number;
  beats: number;
  breathsPerMin: number | null;
  peakFraction: number | null;
}

export interface RespiratoryOptions {
  windowS?: number;
  fs?: number;
  loHz?: number;
  hiHz?: number;
  stepHz?: number;
}

interface SpectralTables {
  n: number;
  count: number;
  freqs: Float64Array;
  freqSq: Float64Array;
  hann: Float64Array;
  cos: Float64Array;
  sin: Float64Array;
  power: Float64Array;
  ys: Float64Array;
  den: number;
}

let tables: { key: string; value: SpectralTables } | null = null;

// The twiddles and window depend only on these parameters, so one entry serves every window of a night.
function spectralTables(windowS: number, fs: number, loHz: number, hiHz: number, stepHz: number): SpectralTables {
  const key = `${windowS}|${fs}|${loHz}|${hiHz}|${stepHz}`;
  if (tables !== null && tables.key === key) return tables.value;
  const n = Math.trunc(windowS * fs);
  let count = 0;
  while (loHz + count * stepHz <= hiHz + 1e-9) count++;
  const freqs = new Float64Array(count);
  const freqSq = new Float64Array(count);
  const cos = new Float64Array(count * n);
  const sin = new Float64Array(count * n);
  for (let s = 0; s < count; s++) {
    const f = loHz + s * stepHz;
    freqs[s] = f;
    freqSq[s] = f * f;
    const w = (2 * Math.PI * f) / fs;
    for (let m = 0; m < n; m++) {
      cos[s * n + m] = Math.cos(w * m);
      sin[s * n + m] = Math.sin(w * m);
    }
  }
  const hann = new Float64Array(n);
  const xm = (n - 1) / 2;
  let den = 0;
  for (let m = 0; m < n; m++) {
    hann[m] = 0.5 - 0.5 * Math.cos((2 * Math.PI * m) / (n - 1));
    den += (m - xm) ** 2;
  }
  const value = { n, count, freqs, freqSq, hann, cos, sin, power: new Float64Array(count), ys: new Float64Array(n), den };
  tables = { key, value };
  return value;
}

function spectralPeak(
  times: readonly number[],
  values: readonly number[],
  from: number,
  to: number,
  start: number,
  windowS: number,
  fs: number,
  hiHz: number,
  tab: SpectralTables,
): { f: number; fraction: number } | null {
  const n = tab.n;
  const ys = tab.ys;
  const hann = tab.hann;
  const len = to - from;
  const lastIdx = to - 2;
  let k = from;
  for (let m = 0; m < n; m++) {
    let q = start + m / fs;
    while (k < lastIdx && (times[k + 1] as number) < q) k++;
    const t0 = times[k] as number;
    const t1 = times[k + 1] as number;
    const v0 = values[k] as number;
    const v1 = values[k + 1] as number;
    q = q < t0 ? t0 : q > t1 ? t1 : q;
    ys[m] = t1 > t0 ? v0 + ((v1 - v0) * (q - t0)) / (t1 - t0) : v0;
  }
  let sum = 0;
  for (let m = 0; m < n; m++) sum += ys[m] as number;
  const mean = sum / n;
  const xm = (n - 1) / 2;
  let num = 0;
  for (let m = 0; m < n; m++) num += (m - xm) * ((ys[m] as number) - mean);
  const slope = num / tab.den;
  for (let m = 0; m < n; m++) {
    ys[m] = ((ys[m] as number) - mean - slope * (m - xm)) * (hann[m] as number);
  }
  const top = Math.min(hiHz, (0.5 * len) / windowS);
  let bestF: number | null = null;
  let bestP = -1;
  let total = 0;
  let bins = 0;
  const freqs = tab.freqs;
  const freqSq = tab.freqSq;
  const power = tab.power;
  while (bins < tab.count && (freqs[bins] as number) <= top + 1e-9) bins++;
  dftPowers(ys, tab.cos, tab.sin, bins, power);
  for (let s = 0; s < bins; s++) {
    const p = (power[s] as number) * (freqSq[s] as number);
    total += p;
    if (p > bestP) {
      bestF = freqs[s] as number;
      bestP = p;
    }
  }
  if (bestF === null || !(total > 0)) return null;
  return { f: bestF, fraction: bestP / total };
}

export function respiratoryWindows(rrMs: number[], options: RespiratoryOptions = {}): RespiratoryWindow[] {
  const windowS = options.windowS ?? RESP_WINDOW_S;
  const fs = options.fs ?? 4;
  const loHz = options.loHz ?? 0.1;
  const hiHz = options.hiHz ?? 0.5;
  const stepHz = options.stepHz ?? 0.005;
  const rr = cleanRr(rrMs);
  const n = rr.length;
  const times = new Array<number>(n);
  let acc = 0;
  for (let idx = 0; idx < n; idx++) {
    acc += (rr[idx] as number) / 1000;
    times[idx] = acc;
  }
  const out: RespiratoryWindow[] = [];
  const lastTime = times[n - 1];
  const tab = spectralTables(windowS, fs, loHz, hiHz, stepHz);
  const minBeats = Math.max(4, windowS / 3);
  let start = 0;
  let i = 0;
  while (lastTime !== undefined && start + windowS <= lastTime) {
    const end = start + windowS;
    while (i < n && (times[i] as number) < start) i++;
    let j = i;
    while (j < n && (times[j] as number) < end) j++;
    const beats = j - i;
    const row: RespiratoryWindow = { startS: start, endS: end, beats, breathsPerMin: null, peakFraction: null };
    if (beats >= minBeats) {
      const peak = spectralPeak(times, rr, i, j, start, windowS, fs, hiHz, tab);
      if (peak !== null) {
        row.breathsPerMin = peak.f * 60;
        row.peakFraction = peak.fraction;
      }
    }
    out.push(row);
    start = end;
  }
  return out;
}

export function respiratoryRate(samples: Sample[], night: Night): Outcome<number> {
  const guard = nightGuard(samples, night);
  if (guard !== null) return fail(guard, ALGO.respiratory);
  const slices = periodSlices(sortedUnique(samples), night);
  if (slices.every((s) => s.length === 0)) return fail('no-data', ALGO.respiratory);
  if (!slices.some((s) => s.some((x) => x.rr.length > 0))) return fail('missing-signal', ALGO.respiratory);

  const rates: number[] = [];
  for (const slice of slices) {
    const rr: number[] = [];
    for (const s of slice) for (const x of s.rr) rr.push(x);
    for (const w of respiratoryWindows(rr)) if (w.breathsPerMin !== null) rates.push(w.breathsPerMin);
  }
  const coverage = (rates.length * RESP_WINDOW_S) / nightSeconds(night);
  const value = median(rates);
  if (value === null || rates.length < RESP_MIN_WINDOWS || coverage < RESP_MIN_COVERAGE) {
    return fail('low-coverage', ALGO.respiratory);
  }
  return succeed(value, coverage, ALGO.respiratory);
}

export function respiratoryWindowsV2(
  rrMs: readonly number[],
  options: RespiratoryOptions & { minPeakFraction?: number } = {},
): RespiratoryWindow[] {
  const windowS = options.windowS ?? RESP_WINDOW_S;
  const fs = options.fs ?? 4;
  const loHz = options.loHz ?? 0.1;
  const hiHz = options.hiHz ?? 0.5;
  const stepHz = options.stepHz ?? 0.005;
  const minPeakFraction = options.minPeakFraction ?? RESP_MIN_PEAK_FRACTION;
  const { accepted } = cleanRrRelative(rrMs);
  const times: number[] = [];
  const values: number[] = [];
  let acc = 0;
  for (let k = 0; k < rrMs.length; k++) {
    const x = rrMs[k] as number;
    if (Number.isFinite(x) && x > 0) acc += x / 1000;
    if (accepted[k] === true) {
      times.push(acc);
      values.push(x);
    }
  }
  const out: RespiratoryWindow[] = [];
  const tab = spectralTables(windowS, fs, loHz, hiHz, stepHz);
  const minBeats = Math.max(4, windowS / 3);
  const len = times.length;
  let start = 0;
  let i = 0;
  while (rrMs.length > 0 && start + windowS <= acc) {
    const end = start + windowS;
    while (i < len && (times[i] as number) < start) i++;
    let j = i;
    while (j < len && (times[j] as number) < end) j++;
    const beats = j - i;
    const row: RespiratoryWindow = { startS: start, endS: end, beats, breathsPerMin: null, peakFraction: null };
    if (beats >= minBeats) {
      const peak = spectralPeak(times, values, i, j, start, windowS, fs, hiHz, tab);
      if (peak !== null) {
        row.peakFraction = peak.fraction;
        if (peak.fraction >= minPeakFraction) row.breathsPerMin = peak.f * 60;
      }
    }
    out.push(row);
    start = end;
  }
  return out;
}

export function respiratoryRateV2(samples: Sample[], night: Night, minPeakFraction: number = RESP_MIN_PEAK_FRACTION): Outcome<number> {
  const algo = CANDIDATE_ALGO.respiratory;
  const guard = nightGuard(samples, night);
  if (guard !== null) return fail(guard, algo);
  const slices = periodSlices(sortedUnique(samples), night);
  if (slices.every((s) => s.length === 0)) return fail('no-data', algo);
  if (!slices.some((s) => s.some((x) => x.rr.length > 0))) return fail('missing-signal', algo);

  const rates: number[] = [];
  for (const slice of slices) {
    const rr: number[] = [];
    for (const s of slice) for (const x of s.rr) rr.push(x);
    for (const w of respiratoryWindowsV2(rr, { minPeakFraction })) if (w.breathsPerMin !== null) rates.push(w.breathsPerMin);
  }
  const coverage = (rates.length * RESP_WINDOW_S) / nightSeconds(night);
  const value = median(rates);
  if (value === null || rates.length < RESP_MIN_WINDOWS || coverage < RESP_MIN_COVERAGE) return fail('low-coverage', algo);
  return succeed(value, coverage, algo);
}
