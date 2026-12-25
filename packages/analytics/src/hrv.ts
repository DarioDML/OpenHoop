import { itemAt, noItem } from './guards';
import { BEAT_TIMING_TILE_S, noisyBeatTiming } from './beatTiming';
import { RR_MAX_MS, RR_MAX_STEP_MS, RR_MIN_MS, cleanRr, cleanRrRelative, rmssdAccepted } from './rr';
import { isValidHr, median, nightGuard, nightSeconds, periodSlices, sortedUnique } from './series';
import { RESTLESS_MIN_S, restlessThreshold } from './sleep';
import { ALGO, CANDIDATE_ALGO, fail, succeed } from './types';
import type { Night, Outcome, Reason, Sample } from './types';

export const HRV_WINDOW_S = 300;
export const HRV_STEP_S = 30;
export const HRV_MIN_BEAT_FRACTION = 0.6;
export const HRV_MIN_WINDOWS = 20;
export const RHR_WINDOW_S = 300;
export const RHR_MIN_VALID_S = 240;
export const RHR_LOW_BLOCKS = 3;
export const HRV_V2_MIN_BEAT_FRACTION = 0.75;
export const HRV_BEAT_SHARE_PROBES = [0.7, 0.8] as const;

export interface RmssdPoint {
  t: number;
  rmssd: number;
}

export interface HrvNight {
  rmssd: number;
  rejectedShare: number | null;
}

/** `missing-seconds`: too few seconds have a reading for enough beats, however good those readings are. */
export type HrvWindowRejection = 'missing-seconds' | 'no-heart-rate' | 'restless' | 'too-few-beats' | 'too-few-pairs';

interface HrvWindowSpan {
  start: number;
  end: number;
  /** Seconds of the window without a reading. */
  missingS: number;
}

export type HrvWindow = HrvWindowSpan & ({ rmssd: number; rejected: null } | { rmssd: null; rejected: HrvWindowRejection });

export interface HrvBreakdown {
  outcome: Outcome<HrvNight>;
  windows: readonly HrvWindow[];
  acceptedWindows: number;
  neededWindows: number;
  beats: { kept: number; total: number };
  /** Whether the beats' timing was too noisy for HRV; null when the night failed before that check. */
  noisyTiming: boolean | null;
}

class IntervalUnion {
  private total = 0;
  private start = Number.NaN;
  private end = Number.NaN;

  add(start: number, end: number): void {
    if (!Number.isNaN(this.end) && start <= this.end) {
      this.end = Math.max(this.end, end);
      return;
    }
    this.flush();
    this.start = start;
    this.end = end;
  }

  seconds(): number {
    this.flush();
    return this.total;
  }

  private flush(): void {
    if (!Number.isNaN(this.end)) this.total += this.end - this.start;
    this.start = Number.NaN;
    this.end = Number.NaN;
  }
}

function windowRmssdRange(rr: readonly number[], from: number, to: number, meanHr: number, windowS: number, afterGap: ReadonlySet<number>): number | HrvWindowRejection {
  // Metro and Vitest turn an imported constant into a property lookup, which counts in a loop over every beat.
  const minMs = RR_MIN_MS;
  const maxMs = RR_MAX_MS;
  const maxStepMs = RR_MAX_STEP_MS;
  const expectedBeats = (meanHr / 60) * windowS;
  const minClean = HRV_MIN_BEAT_FRACTION * expectedBeats;
  let cleanCount = 0;
  let diffCount = 0;
  let sum = 0;
  let prev = Number.NaN;
  for (let i = from; i < to; i++) {
    const x = rr[i];
    if (x === undefined) throw noItem(i, rr.length);
    if (afterGap.has(i)) prev = Number.NaN;
    if (!(x >= minMs && x <= maxMs)) continue;
    if (Number.isNaN(prev)) {
      cleanCount++;
    } else {
      const d = x - prev;
      if (Math.abs(d) < maxStepMs) {
        cleanCount++;
        sum += d * d;
        diffCount++;
      }
    }
    prev = x;
  }
  if (cleanCount < minClean) return 'too-few-beats';
  if (diffCount < 10) return 'too-few-pairs';
  return Math.sqrt(sum / diffCount);
}

export function rmssdSeries(samples: readonly Sample[], windowS: number): RmssdPoint[] {
  if (!(windowS > 0)) return [];
  const sorted = sortedUnique(samples);
  const origin = sorted[0]?.t;
  if (origin === undefined) return [];
  const out: RmssdPoint[] = [];
  let i = 0;
  while (i < sorted.length) {
    const start = origin + Math.floor(((sorted[i]?.t ?? origin) - origin) / windowS) * windowS;
    const end = start + windowS;
    const rr: number[] = [];
    const afterGap = new Set<number>();
    let last: number | null = null;
    let count = 0;
    let sum = 0;
    while (i < sorted.length && (sorted[i]?.t ?? Infinity) < end) {
      const s = sorted[i];
      i++;
      if (s === undefined) continue;
      if (last !== null && s.t - last > 1) afterGap.add(rr.length);
      last = s.t;
      if (isValidHr(s.hr)) {
        count++;
        sum += s.hr;
      }
      for (const x of s.rr) rr.push(x);
    }
    if (count === 0) continue;
    const value = windowRmssdRange(rr, 0, rr.length, sum / count, windowS, afterGap);
    if (typeof value === 'number') out.push({ t: start, rmssd: value });
  }
  return out;
}

const NO_BEATS: HrvBreakdown['beats'] = { kept: 0, total: 0 };

class WindowLog {
  readonly windows: HrvWindow[] = [];
  readonly values: number[] = [];
  private readonly tiles: Sample[][] = [];
  private readonly covered = new IntervalUnion();
  private readonly neededS: number;

  constructor(minBeatFraction: number) {
    this.neededS = minBeatFraction * HRV_WINDOW_S;
  }

  add(onset: number, start: number, result: number | HrvWindowRejection, slice: readonly Sample[], lo: number, hi: number): void {
    const end = start + HRV_WINDOW_S;
    const missingS = HRV_WINDOW_S - (hi - lo);
    if (typeof result !== 'number') {
      this.windows.push({ start, end, missingS, rmssd: null, rejected: result !== 'restless' && hi - lo < this.neededS ? 'missing-seconds' : result });
      return;
    }
    this.windows.push({ start, end, missingS, rmssd: result, rejected: null });
    this.values.push(result);
    if ((start - onset) % BEAT_TIMING_TILE_S === 0) this.tiles.push(slice.slice(lo, hi));
    this.covered.add(start, end);
  }

  breakdown(night: Night, algo: string, beats: HrvBreakdown['beats']): HrvBreakdown {
    const value = median(this.values);
    const enough = this.values.length >= HRV_MIN_WINDOWS && value !== null;
    const noisyTiming = enough ? noisyBeatTiming(this.tiles) : null;
    return {
      outcome:
        !enough || noisyTiming === true
          ? fail('low-coverage', algo)
          : succeed({ rmssd: value, rejectedShare: beats.total > 0 ? 1 - beats.kept / beats.total : null }, this.covered.seconds() / nightSeconds(night), algo),
      windows: this.windows,
      acceptedWindows: this.values.length,
      neededWindows: HRV_MIN_WINDOWS,
      beats,
      noisyTiming,
    };
  }
}

function noWindows(reason: Reason, algo: string): HrvBreakdown {
  return { outcome: fail(reason, algo), windows: [], acceptedWindows: 0, neededWindows: HRV_MIN_WINDOWS, beats: NO_BEATS, noisyTiming: null };
}

function beatSlices(samples: readonly Sample[], night: Night): Sample[][] | Reason {
  const guard = nightGuard(samples, night);
  if (guard !== null) return guard;
  const slices = periodSlices(sortedUnique(samples), night);
  if (slices.every((s) => s.length === 0)) return 'no-data';
  return slices.some((s) => s.some((x) => x.rr.length > 0)) ? slices : 'missing-signal';
}

function windowsV1(samples: readonly Sample[], night: Night): { log: WindowLog; beats: number[][] } | Reason {
  const slices = beatSlices(samples, night);
  if (typeof slices === 'string') return slices;
  const log = new WindowLog(HRV_MIN_BEAT_FRACTION);
  const beats: number[][] = [];
  night.periods.forEach((period, p) => {
    const slice = slices[p] ?? [];
    const n = slice.length;
    const hrCount = new Float64Array(n + 1);
    const hrSum = new Float64Array(n + 1);
    const firstBeat = new Int32Array(n + 1);
    const rrFlat: number[] = [];
    const afterGap = new Set<number>();
    let validSeconds = 0;
    let hrTotal = 0;
    let lastT = Infinity;
    for (let i = 0; i < n; i++) {
      const s = slice[i];
      if (s === undefined) throw noItem(i, n);
      const hr = s.hr;
      if (isValidHr(hr)) {
        validSeconds++;
        hrTotal += hr;
      }
      hrCount[i + 1] = validSeconds;
      hrSum[i + 1] = hrTotal;
      const srr = s.rr;
      if (s.t - lastT > 1) afterGap.add(rrFlat.length);
      lastT = s.t;
      for (let j = 0; j < srr.length; j++) {
        const x = srr[j];
        if (x === undefined) throw noItem(j, srr.length);
        rrFlat.push(x);
      }
      firstBeat[i + 1] = rrFlat.length;
    }
    let lo = 0;
    let hi = 0;
    for (let start = period.onset; start + HRV_WINDOW_S <= period.offset + 1; start += HRV_STEP_S) {
      const end = start + HRV_WINDOW_S;
      while (lo < n && (slice[lo]?.t ?? Infinity) < start) lo++;
      if (hi < lo) hi = lo;
      while (hi < n && (slice[hi]?.t ?? Infinity) < end) hi++;
      const count = itemAt(hrCount, hi) - itemAt(hrCount, lo);
      const meanHr = (itemAt(hrSum, hi) - itemAt(hrSum, lo)) / count;
      const result = count === 0 ? 'no-heart-rate' : windowRmssdRange(rrFlat, itemAt(firstBeat, lo), itemAt(firstBeat, hi), meanHr, HRV_WINDOW_S, afterGap);
      log.add(period.onset, start, result, slice, lo, hi);
    }
    beats.push(rrFlat);
  });
  return { log, beats };
}

export function explainHrvV1(samples: readonly Sample[], night: Night): HrvBreakdown {
  const windows = windowsV1(samples, night);
  if (typeof windows === 'string') return noWindows(windows, CANDIDATE_ALGO.hrvV1);
  const rr = windows.beats.flat();
  return windows.log.breakdown(night, CANDIDATE_ALGO.hrvV1, { kept: cleanRr(rr).length, total: rr.length });
}

export function nightlyHrv(samples: Sample[], night: Night): Outcome<number> {
  const windows = windowsV1(samples, night);
  if (typeof windows === 'string') return fail(windows, CANDIDATE_ALGO.hrvV1);
  const { outcome } = windows.log.breakdown(night, CANDIDATE_ALGO.hrvV1, NO_BEATS);
  return outcome.ok ? { ...outcome, value: outcome.value.rmssd } : outcome;
}

export function nightlyHrvV1WithShare(samples: Sample[], night: Night): Outcome<HrvNight> {
  return explainHrvV1(samples, night).outcome;
}

interface CleanedBeats {
  rr: number[];
  afterGap: Set<number>;
  firstBeat: Int32Array;
  restless: Int32Array;
  accepted: boolean[];
  acceptedMs: Float64Array;
  kept: number;
  total: number;
}

function cleanedBeats(slice: readonly Sample[]): CleanedBeats {
  const n = slice.length;
  const rr: number[] = [];
  const afterGap = new Set<number>();
  const firstBeat = new Int32Array(n + 1);
  const restless = new Int32Array(n + 1);
  const restlessG = restlessThreshold(slice, 0, n);
  for (let i = 0; i < n; i++) {
    const s = slice[i];
    firstBeat[i] = rr.length;
    const before = slice[i - 1];
    if (s !== undefined && before !== undefined && s.t - before.t > 1) afterGap.add(rr.length);
    for (const x of s?.rr ?? []) rr.push(x);
    const motion = s?.motionG ?? null;
    restless[i + 1] = (restless[i] ?? 0) + (motion !== null && motion > restlessG ? 1 : 0);
  }
  firstBeat[n] = rr.length;
  const { accepted, kept, total } = cleanRrRelative(rr);
  const acceptedMs = new Float64Array(rr.length + 1);
  for (let b = 0; b < rr.length; b++) acceptedMs[b + 1] = (acceptedMs[b] ?? 0) + (accepted[b] === true ? (rr[b] ?? 0) : 0);
  return { rr, afterGap, firstBeat, restless, accepted, acceptedMs, kept, total };
}

function cleanedWindowRmssd(beats: CleanedBeats, lo: number, hi: number, minAcceptedMs: number): number | HrvWindowRejection {
  if ((beats.restless[hi] ?? 0) - (beats.restless[lo] ?? 0) >= RESTLESS_MIN_S) return 'restless';
  const from = beats.firstBeat[lo] ?? 0;
  const to = beats.firstBeat[hi] ?? 0;
  if ((beats.acceptedMs[to] ?? 0) - (beats.acceptedMs[from] ?? 0) < minAcceptedMs) return 'too-few-beats';
  return rmssdAccepted(beats.rr, beats.accepted, from, to, beats.afterGap) ?? 'too-few-pairs';
}

export function rmssdSeriesV2(samples: readonly Sample[], windowS: number): RmssdPoint[] {
  if (!(windowS > 0)) return [];
  const sorted = sortedUnique(samples);
  const origin = sorted[0]?.t;
  if (origin === undefined) return [];
  const beats = cleanedBeats(sorted);
  const minAcceptedMs = HRV_V2_MIN_BEAT_FRACTION * windowS * 1000;
  const out: RmssdPoint[] = [];
  let lo = 0;
  while (lo < sorted.length) {
    const start = origin + Math.floor(((sorted[lo]?.t ?? origin) - origin) / windowS) * windowS;
    let hi = lo;
    while (hi < sorted.length && (sorted[hi]?.t ?? Infinity) < start + windowS) hi++;
    const value = cleanedWindowRmssd(beats, lo, hi, minAcceptedMs);
    if (typeof value === 'number') out.push({ t: start, rmssd: value });
    lo = hi;
  }
  return out;
}

export function explainHrvV2(samples: readonly Sample[], night: Night, minBeatFraction: number = HRV_V2_MIN_BEAT_FRACTION): HrvBreakdown {
  const slices = beatSlices(samples, night);
  if (typeof slices === 'string') return noWindows(slices, ALGO.hrv);
  const minAcceptedMs = minBeatFraction * HRV_WINDOW_S * 1000;
  const log = new WindowLog(minBeatFraction);
  let kept = 0;
  let total = 0;
  night.periods.forEach((period, p) => {
    const slice = slices[p] ?? [];
    const n = slice.length;
    const beats = cleanedBeats(slice);
    kept += beats.kept;
    total += beats.total;

    let lo = 0;
    let hi = 0;
    for (let start = period.onset; start + HRV_WINDOW_S <= period.offset + 1; start += HRV_STEP_S) {
      const end = start + HRV_WINDOW_S;
      while (lo < n && (slice[lo]?.t ?? Infinity) < start) lo++;
      if (hi < lo) hi = lo;
      while (hi < n && (slice[hi]?.t ?? Infinity) < end) hi++;
      log.add(period.onset, start, cleanedWindowRmssd(beats, lo, hi, minAcceptedMs), slice, lo, hi);
    }
  });
  return log.breakdown(night, ALGO.hrv, { kept, total });
}

export function nightlyHrvV2(samples: Sample[], night: Night, minBeatFraction: number = HRV_V2_MIN_BEAT_FRACTION): Outcome<HrvNight> {
  return explainHrvV2(samples, night, minBeatFraction).outcome;
}

function restBlockMeans(samples: Sample[], night: Night, algo: string): Outcome<number[]> {
  const guard = nightGuard(samples, night);
  if (guard !== null) return fail(guard, algo);
  const slices = periodSlices(sortedUnique(samples), night);
  if (slices.every((s) => s.length === 0)) return fail('no-data', algo);
  if (!slices.some((s) => s.some((x) => isValidHr(x.hr)))) return fail('missing-signal', algo);

  const means: number[] = [];
  for (let p = 0; p < night.periods.length; p++) {
    const onset = night.periods[p]?.onset ?? 0;
    let block = Number.NaN;
    let count = 0;
    let sum = 0;
    for (const s of slices[p] ?? []) {
      const b = Math.floor((s.t - onset) / RHR_WINDOW_S);
      if (b !== block) {
        if (count >= RHR_MIN_VALID_S) means.push(sum / count);
        block = b;
        count = 0;
        sum = 0;
      }
      if (isValidHr(s.hr)) {
        count++;
        sum += s.hr;
      }
    }
    if (count >= RHR_MIN_VALID_S) means.push(sum / count);
  }

  if (means.length === 0) return fail('low-coverage', algo);
  return succeed(means, (means.length * RHR_WINDOW_S) / nightSeconds(night), algo);
}

export function restingHr(samples: Sample[], night: Night): Outcome<number> {
  const blocks = restBlockMeans(samples, night, ALGO.restingHr);
  if (!blocks.ok) return blocks;
  return succeed(Math.min(...blocks.value), blocks.coverage, ALGO.restingHr);
}

export function restingHrLow3(samples: Sample[], night: Night): Outcome<number> {
  const blocks = restBlockMeans(samples, night, CANDIDATE_ALGO.restingHr);
  if (!blocks.ok) return blocks;
  const lowest = blocks.value.slice().sort((a, b) => a - b).slice(0, RHR_LOW_BLOCKS);
  return succeed(lowest.reduce((a, b) => a + b, 0) / lowest.length, blocks.coverage, CANDIDATE_ALGO.restingHr);
}
