import { itemAt, noItem } from './guards';
import { numericKernels } from './kernels';
import { RR_MAX_STEP_MS, cleanRrRelative, inRrRange } from './rr';
import { beatRuns, median, nightGuard, nightSeconds, periodSlices, sortedUnique } from './series';
import { ALGO, CANDIDATE_ALGO, fail, succeed } from './types';
import type { Night, Outcome, Sample } from './types';

export const RESP_WINDOW_S = 60;
export const RESP_MIN_WINDOWS = 20;
export const RESP_MIN_COVERAGE = 0.5;
export const RESP_MIN_PEAK_FRACTION = 0.1;
/** From this share of clear minutes the rate can be trusted, see docs/evidence.md. */
export const RESP_CLEAR_SHARE = 0.2;

export interface RespiratoryWindow {
  startS: number;
  endS: number;
  beats: number;
  breathsPerMin: number | null;
  peakFraction: number | null;
}

export interface RespiratoryNight {
  perMin: number;
  /** Share of the minutes in which breathing stood out in the beat intervals. */
  clearShare: number;
}

export interface RespiratoryOptions {
  windowS?: number;
  fs?: number;
  loHz?: number;
  hiHz?: number;
  stepHz?: number;
  /** Beats that follow missing seconds, with how many seconds were missing. */
  gaps?: ReadonlyMap<number, number>;
}

interface SpectralTables {
  n: number;
  count: number;
  freqs: Float64Array;
  hann: Float64Array;
  cos: Float64Array;
  sin: Float64Array;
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
  const cos = new Float64Array(count * n);
  const sin = new Float64Array(count * n);
  for (let s = 0; s < count; s++) {
    const f = loHz + s * stepHz;
    freqs[s] = f;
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
  const value = { n, count, freqs, hann, cos, sin, den };
  tables = { key, value };
  return value;
}

/** The windows of a night whose spectra are still to be worked out, so all of them go through the kernel together. */
class PeakBatch {
  private readonly rows: { row: RespiratoryWindow; ys: Float64Array; bins: number }[] = [];
  constructor(private readonly tab: SpectralTables) {}

  add(row: RespiratoryWindow, ys: Float64Array, bins: number): void {
    this.rows.push({ row, ys, bins });
  }

  /** Calls `found` with the strongest breathing rate of each window that has one. */
  finish(found: (row: RespiratoryWindow, f: number, fraction: number) => void): void {
    const { n, count, cos, sin, freqs } = this.tab;
    const size = this.rows.length;
    if (size === 0) return;
    const series = new Float64Array(size * n);
    this.rows.forEach(({ ys }, r) => series.set(ys, r * n));
    const powers = new Float64Array(size * count);
    numericKernels().powers(series, cos, sin, Int32Array.from(this.rows, (r) => r.bins), powers);
    this.rows.forEach(({ row, bins }, r) => {
      const peak = strongest(powers.subarray(r * count, (r + 1) * count), freqs, bins);
      if (peak !== null) found(row, peak.f, peak.fraction);
    });
  }
}

function strongest(power: Float64Array, freqs: Float64Array, bins: number): { f: number; fraction: number } | null {
  let bestF: number | null = null;
  let bestP = -1;
  let total = 0;
  for (let s = 0; s < bins; s++) {
    const f = freqs[s];
    const raw = power[s];
    if (f === undefined || raw === undefined) throw noItem(s, power.length);
    const p = raw * f * f;
    total += p;
    if (p > bestP) {
      bestF = f;
      bestP = p;
    }
  }
  if (bestF === null || !(total > 0)) return null;
  return { f: bestF, fraction: bestP / total };
}

/** The frequencies a window with this many beats can show. */
function binsFor(beats: number, windowS: number, hiHz: number, tab: SpectralTables): number {
  const top = Math.min(hiHz, (0.5 * beats) / windowS);
  let bins = 0;
  while (bins < tab.count && itemAt(tab.freqs, bins) <= top + 1e-9) bins++;
  return bins;
}

/** The beat intervals of a window at even steps, without their trend and faded out at both ends. */
function windowSeries(
  times: readonly number[],
  values: readonly number[],
  from: number,
  to: number,
  start: number,
  fs: number,
  tab: SpectralTables,
): Float64Array {
  const n = tab.n;
  const ys = new Float64Array(n);
  const hann = tab.hann;
  const lastIdx = to - 2;
  let k = from;
  for (let m = 0; m < n; m++) {
    let q = start + m / fs;
    while (k < lastIdx) {
      const time = times[k + 1];
      if (time === undefined) throw noItem(k + 1, times.length);
      if (!(time < q)) break;
      k++;
    }
    const t0 = times[k];
    const t1 = times[k + 1];
    const v0 = values[k];
    const v1 = values[k + 1];
    if (t0 === undefined || t1 === undefined || v0 === undefined || v1 === undefined) throw noItem(k + 1, times.length);
    q = q < t0 ? t0 : q > t1 ? t1 : q;
    ys[m] = t1 > t0 ? v0 + ((v1 - v0) * (q - t0)) / (t1 - t0) : v0;
  }
  let sum = 0;
  for (let m = 0; m < n; m++) {
    const y = ys[m];
    if (y === undefined) throw noItem(m, n);
    sum += y;
  }
  const mean = sum / n;
  const xm = (n - 1) / 2;
  let num = 0;
  for (let m = 0; m < n; m++) {
    const y = ys[m];
    if (y === undefined) throw noItem(m, n);
    num += (m - xm) * (y - mean);
  }
  const slope = num / tab.den;
  for (let m = 0; m < n; m++) {
    const y = ys[m];
    const w = hann[m];
    if (y === undefined || w === undefined) throw noItem(m, n);
    ys[m] = (y - mean - slope * (m - xm)) * w;
  }
  return ys;
}

/** The index of the first time at or after `limit`, looking from `from` on. */
function firstFrom(times: readonly number[], from: number, limit: number): number {
  let i = from;
  for (; i < times.length; i++) {
    const time = times[i];
    if (time === undefined) throw noItem(i, times.length);
    if (!(time < limit)) break;
  }
  return i;
}

export function respiratoryWindows(rrMs: number[], options: RespiratoryOptions = {}): RespiratoryWindow[] {
  const windowS = options.windowS ?? RESP_WINDOW_S;
  const fs = options.fs ?? 4;
  const loHz = options.loHz ?? 0.1;
  const hiHz = options.hiHz ?? 0.5;
  const stepHz = options.stepHz ?? 0.005;
  const rr: number[] = [];
  const times: number[] = [];
  let acc = 0;
  let prev: number | null = null;
  for (const [k, x] of rrMs.entries()) {
    const missingS = options.gaps?.get(k);
    if (missingS !== undefined) {
      acc += missingS;
      prev = null;
    }
    if (!inRrRange(x)) continue;
    if (prev === null || Math.abs(x - prev) < RR_MAX_STEP_MS) {
      acc += x / 1000;
      rr.push(x);
      times.push(acc);
    }
    prev = x;
  }
  const n = rr.length;
  const out: RespiratoryWindow[] = [];
  const lastTime = times[n - 1];
  const tab = spectralTables(windowS, fs, loHz, hiHz, stepHz);
  const batch = new PeakBatch(tab);
  const minBeats = Math.max(4, windowS / 3);
  let start = 0;
  let i = 0;
  while (lastTime !== undefined && start + windowS <= lastTime) {
    const end = start + windowS;
    i = firstFrom(times, i, start);
    const j = firstFrom(times, i, end);
    const beats = j - i;
    const row: RespiratoryWindow = { startS: start, endS: end, beats, breathsPerMin: null, peakFraction: null };
    if (beats >= minBeats) {
      batch.add(row, windowSeries(times, rr, i, j, start, fs, tab), binsFor(beats, windowS, hiHz, tab));
    }
    out.push(row);
    start = end;
  }
  batch.finish((row, f, fraction) => {
    row.breathsPerMin = f * 60;
    row.peakFraction = fraction;
  });
  return out;
}

function clearShare(windows: readonly RespiratoryWindow[]): number {
  return windows.filter((w) => w.peakFraction !== null && w.peakFraction >= RESP_MIN_PEAK_FRACTION).length / windows.length;
}

export function respiratoryRate(samples: Sample[], night: Night): Outcome<RespiratoryNight> {
  const guard = nightGuard(samples, night);
  if (guard !== null) return fail(guard, ALGO.respiratory);
  const slices = periodSlices(sortedUnique(samples), night);
  if (slices.every((s) => s.length === 0)) return fail('no-data', ALGO.respiratory);
  if (!slices.some((s) => s.some((x) => x.rr.length > 0))) return fail('missing-signal', ALGO.respiratory);

  const windows: RespiratoryWindow[] = [];
  for (const slice of slices) {
    for (const { rr, gaps } of beatRuns(slice, RESP_WINDOW_S)) for (const w of respiratoryWindows(rr, { gaps })) windows.push(w);
  }
  const rates = windows.map((w) => w.breathsPerMin).filter((v): v is number => v !== null);
  const coverage = (rates.length * RESP_WINDOW_S) / nightSeconds(night);
  const value = median(rates);
  if (value === null || rates.length < RESP_MIN_WINDOWS || coverage < RESP_MIN_COVERAGE) {
    return fail('low-coverage', ALGO.respiratory);
  }
  return succeed({ perMin: value, clearShare: clearShare(windows) }, coverage, ALGO.respiratory);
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
    const x = rrMs[k];
    if (x === undefined) throw noItem(k, rrMs.length);
    acc += options.gaps?.get(k) ?? 0;
    if (Number.isFinite(x) && x > 0) acc += x / 1000;
    if (accepted[k] === true) {
      times.push(acc);
      values.push(x);
    }
  }
  const out: RespiratoryWindow[] = [];
  const tab = spectralTables(windowS, fs, loHz, hiHz, stepHz);
  const batch = new PeakBatch(tab);
  const minBeats = Math.max(4, windowS / 3);
  let start = 0;
  let i = 0;
  while (rrMs.length > 0 && start + windowS <= acc) {
    const end = start + windowS;
    i = firstFrom(times, i, start);
    const j = firstFrom(times, i, end);
    const beats = j - i;
    const row: RespiratoryWindow = { startS: start, endS: end, beats, breathsPerMin: null, peakFraction: null };
    if (beats >= minBeats) {
      batch.add(row, windowSeries(times, values, i, j, start, fs, tab), binsFor(beats, windowS, hiHz, tab));
    }
    out.push(row);
    start = end;
  }
  batch.finish((row, f, fraction) => {
    row.peakFraction = fraction;
    if (fraction >= minPeakFraction) row.breathsPerMin = f * 60;
  });
  return out;
}

export function respiratoryRateV2(samples: Sample[], night: Night, minPeakFraction: number = RESP_MIN_PEAK_FRACTION): Outcome<RespiratoryNight> {
  const algo = CANDIDATE_ALGO.respiratory;
  const guard = nightGuard(samples, night);
  if (guard !== null) return fail(guard, algo);
  const slices = periodSlices(sortedUnique(samples), night);
  if (slices.every((s) => s.length === 0)) return fail('no-data', algo);
  if (!slices.some((s) => s.some((x) => x.rr.length > 0))) return fail('missing-signal', algo);

  const windows: RespiratoryWindow[] = [];
  for (const slice of slices) {
    for (const { rr, gaps } of beatRuns(slice, RESP_WINDOW_S)) for (const w of respiratoryWindowsV2(rr, { minPeakFraction, gaps })) windows.push(w);
  }
  const rates = windows.map((w) => w.breathsPerMin).filter((v): v is number => v !== null);
  const coverage = (rates.length * RESP_WINDOW_S) / nightSeconds(night);
  const value = median(rates);
  if (value === null || rates.length < RESP_MIN_WINDOWS || coverage < RESP_MIN_COVERAGE) return fail('low-coverage', algo);
  return succeed({ perMin: value, clearShare: clearShare(windows) }, coverage, algo);
}
