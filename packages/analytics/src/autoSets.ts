import type { MotionSecond } from './strengthMotion';

export const AUTO_SETS = {
  minSetS: 4,
  closeSilenceS: 15,
  minReps: 3,
  endTrimS: 0.5,
  doneMatchS: 20,
  bridgeGapS: 15,
  windowS: 0.5,
  movementSpanS: 1,
  gravityWindowS: 3,
  periodSpanS: 6,
  periodRateHz: 20,
  periodMinLagS: 0.5,
  periodMaxLagS: 4.5,
  periodMinAcf: 0.3,
  gyroWeightGPerDps: 0.001,
  quietPercentile: 0.1,
  activityRatio: 3,
  activityFloorG: 0.02,
  activityCeilingG: 0.1,
  minRepPeriodS: 1.4,
  swingSpanS: 3,
  stepGuardS: 3,
  liftingScore: 0.5,
  quietLookbackS: 60,
  maxSetS: 120,
} as const;

const C = AUTO_SETS;

export interface MotionWindow {
  start: number;
  end: number;
  present: boolean;
  movementG: number;
  tilt: [number, number, number];
  periodS: number | null;
  swingS: number | null;
  stepped: boolean;
  walking: boolean;
  score: number;
}

export interface Series {
  rate: number;
  time: number[];
  ax: number[];
  ay: number[];
  az: number[];
  gyro: number[];
}

function finite(v: number | undefined): number {
  return v !== undefined && Number.isFinite(v) ? v : 0;
}

export function seriesOf(seconds: readonly MotionSecond[], from: number, to: number): Series | null {
  const inRange = seconds.filter((s) => s.t + 1 > from && s.t < to).sort((a, b) => a.t - b.t);
  const first = inRange[0];
  if (first === undefined) return null;
  const rate = Math.max(1, first.rateHz);
  const out: Series = { rate, time: [], ax: [], ay: [], az: [], gyro: [] };
  for (const s of inRange) {
    const n = s.accel[0].length;
    for (let i = 0; i < n; i++) {
      out.time.push(s.t + i / rate);
      out.ax.push(finite(s.accel[0][i]));
      out.ay.push(finite(s.accel[1][i]));
      out.az.push(finite(s.accel[2][i]));
      out.gyro.push(Math.hypot(finite(s.gyro[0][i]), finite(s.gyro[1][i]), finite(s.gyro[2][i])));
    }
  }
  return out;
}

export function movingAverage(x: readonly number[], window: number): number[] {
  const n = x.length;
  const half = Math.max(0, Math.floor(window / 2));
  const prefix = new Array<number>(n + 1).fill(0);
  for (let i = 0; i < n; i++) prefix[i + 1] = (prefix[i] ?? 0) + (x[i] ?? 0);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - half);
    const hi = Math.min(n, i + half + 1);
    out.push(((prefix[hi] ?? 0) - (prefix[lo] ?? 0)) / (hi - lo));
  }
  return out;
}

export function percentile(values: readonly number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))] ?? 0;
}

export function principalAxis(cols: readonly (readonly number[])[]): number[] {
  const d = cols.length;
  const n = cols[0]?.length ?? 0;
  const mean = cols.map((c) => c.reduce((a, b) => a + b, 0) / Math.max(1, n));
  const cov = Array.from({ length: d }, () => new Array<number>(d).fill(0));
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < d; a++) {
      const da = (cols[a]?.[i] ?? 0) - (mean[a] ?? 0);
      const row = cov[a];
      if (row === undefined) continue;
      for (let b = 0; b < d; b++) row[b] = (row[b] ?? 0) + da * ((cols[b]?.[i] ?? 0) - (mean[b] ?? 0));
    }
  }
  let v = new Array<number>(d).fill(1);
  for (let k = 0; k < 50; k++) {
    const next = cov.map((row) => row.reduce((sum, c, j) => sum + c * (v[j] ?? 0), 0));
    const norm = Math.hypot(...next);
    if (norm === 0) return v.map((_, j) => (j === d - 1 ? 1 : 0));
    v = next.map((x) => x / norm);
  }
  return v;
}

/** Autocorrelation period of a signal, in samples, or null when no lag correlates well enough. */
export function periodSamples(signal: readonly number[], minLag: number, maxLag: number, minAcf: number): number | null {
  const n = signal.length;
  const top = Math.min(maxLag, n - 1);
  if (top <= minLag) return null;
  const mean = signal.reduce((a, b) => a + b, 0) / n;
  const x = signal.map((v) => v - mean);
  const energy = x.reduce((a, v) => a + v * v, 0);
  if (energy <= 0) return null;
  const acf = (lag: number): number => {
    let sum = 0;
    for (let i = 0; i + lag < n; i++) sum += (x[i] ?? 0) * (x[i + lag] ?? 0);
    return sum / energy;
  };
  let lag = 1;
  while (lag <= top && acf(lag) > 0) lag++;
  let best = Number.NEGATIVE_INFINITY;
  let bestLag = 0;
  for (let k = Math.max(lag, minLag); k <= top; k++) {
    const r = acf(k);
    if (r > best) {
      best = r;
      bestLag = k;
    }
  }
  return best >= minAcf ? bestLag : null;
}

function binned(s: Series, rateHz: number): { time: number[]; ax: number[]; ay: number[]; az: number[] } {
  const step = Math.max(1, Math.round(s.rate / rateHz));
  const out = { time: [] as number[], ax: [] as number[], ay: [] as number[], az: [] as number[] };
  for (let i = 0; i + step <= s.time.length; i += step) {
    let x = 0;
    let y = 0;
    let z = 0;
    for (let j = i; j < i + step; j++) {
      x += s.ax[j] ?? 0;
      y += s.ay[j] ?? 0;
      z += s.az[j] ?? 0;
    }
    out.time.push(s.time[i] ?? 0);
    out.ax.push(x / step);
    out.ay.push(y / step);
    out.az.push(z / step);
  }
  return out;
}

function lowerIndex(time: readonly number[], t: number): number {
  let lo = 0;
  let hi = time.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((time[mid] ?? 0) < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function motionWindows(seconds: readonly MotionSecond[], from: number, to: number, stepTimes: readonly number[], quietFrom = from): MotionWindow[] {
  const lead = Math.max(0, Math.ceil((from - quietFrom) / C.windowS - 1e-9)) * C.windowS;
  const first = from - lead;
  const margin = Math.max(C.gravityWindowS, C.periodSpanS / 2);
  const s = seriesOf(seconds, first - margin, to + margin);
  const starts: number[] = [];
  for (let t = first; t + C.windowS <= to + 1e-9; t += C.windowS) starts.push(Math.round(t * 1000) / 1000);
  const scanned = (w: MotionWindow): boolean => w.start >= from - 1e-9;
  if (s === null) return starts.map((start) => emptyWindow(start, stepTimes)).filter(scanned);

  const gWin = Math.round(C.gravityWindowS * s.rate);
  const gx = movingAverage(s.ax, gWin);
  const gy = movingAverage(s.ay, gWin);
  const gz = movingAverage(s.az, gWin);
  const dyn = s.ax.map((x, i) => Math.hypot(x - (gx[i] ?? 0), (s.ay[i] ?? 0) - (gy[i] ?? 0), (s.az[i] ?? 0) - (gz[i] ?? 0)));
  const low = binned(s, C.periodRateHz);

  const windows = starts.map((start): MotionWindow => {
    const end = start + C.windowS;
    const lo = lowerIndex(s.time, start);
    const hi = lowerIndex(s.time, end);
    if (hi <= lo) return emptyWindow(start, stepTimes);
    const pad = (C.movementSpanS - C.windowS) / 2;
    const mlo = lowerIndex(s.time, start - pad);
    const mhi = lowerIndex(s.time, end + pad);
    let power = 0;
    let rot = 0;
    for (let i = mlo; i < mhi; i++) {
      power += (dyn[i] ?? 0) ** 2;
      rot += s.gyro[i] ?? 0;
    }
    const count = Math.max(1, mhi - mlo);
    const movementG = Math.sqrt(power / count) + C.gyroWeightGPerDps * (rot / count);
    let tx = 0;
    let ty = 0;
    let tz = 0;
    for (let i = lo; i < hi; i++) {
      tx += gx[i] ?? 0;
      ty += gy[i] ?? 0;
      tz += gz[i] ?? 0;
    }
    const norm = Math.hypot(tx, ty, tz) || 1;
    return {
      start,
      end,
      present: true,
      movementG,
      tilt: [tx / norm, ty / norm, tz / norm],
      periodS: periodAround(low, start + C.windowS / 2, C.periodSpanS, C.periodMaxLagS),
      swingS: periodAround(low, start + C.windowS / 2, C.swingSpanS, C.minRepPeriodS),
      stepped: steppedNear(stepTimes, start, end),
      walking: false,
      score: 0,
    };
  });

  const present = windows.filter((w) => w.present).map((w) => w.movementG);
  const quiet = Math.min(C.activityCeilingG, Math.max(C.activityFloorG, C.activityRatio * percentile(present, C.quietPercentile)));
  return windows.filter(scanned).map((w) => ({ ...w, walking: walkingOf(w, quiet), score: scoreOf(w, quiet) }));
}

function emptyWindow(start: number, stepTimes: readonly number[]): MotionWindow {
  const end = start + C.windowS;
  return { start, end, present: false, movementG: 0, tilt: [0, 0, 1], periodS: null, swingS: null, stepped: steppedNear(stepTimes, start, end), walking: false, score: 0 };
}

function steppedNear(stepTimes: readonly number[], start: number, end: number): boolean {
  return stepTimes.some((t) => t >= start - C.stepGuardS && t <= end + C.stepGuardS);
}

function periodAround(low: { time: number[]; ax: number[]; ay: number[]; az: number[] }, centre: number, spanS: number, maxLagS: number): number | null {
  const lo = lowerIndex(low.time, centre - spanS / 2);
  const hi = lowerIndex(low.time, centre + spanS / 2);
  if (hi - lo < C.periodRateHz * 2) return null;
  const cols = [low.ax.slice(lo, hi), low.ay.slice(lo, hi), low.az.slice(lo, hi)];
  const axis = principalAxis(cols);
  const signal = (cols[0] ?? []).map((x, i) => x * (axis[0] ?? 0) + (cols[1]?.[i] ?? 0) * (axis[1] ?? 0) + (cols[2]?.[i] ?? 0) * (axis[2] ?? 0));
  const lag = periodSamples(signal, Math.round(C.periodMinLagS * C.periodRateHz), Math.round(maxLagS * C.periodRateHz), C.periodMinAcf);
  return lag === null ? null : lag / C.periodRateHz;
}

function walkingOf(w: MotionWindow, quiet: number): boolean {
  if (!w.present) return false;
  return w.stepped || (w.movementG > quiet && ((w.swingS !== null && w.swingS < C.minRepPeriodS) || (w.periodS !== null && w.periodS < C.minRepPeriodS)));
}

function scoreOf(w: MotionWindow, quiet: number): number {
  if (!w.present || w.stepped || w.movementG <= quiet) return 0;
  if ((w.swingS !== null && w.swingS < C.minRepPeriodS) || (w.periodS !== null && w.periodS < C.minRepPeriodS)) return 0;
  return Math.min(1, w.movementG / (2 * quiet));
}

export const REP_COUNT = {
  minRepGapS: 0.6,
  periodMaxS: 8,
  gravityPeriods: 2.5,
  smoothS: 0.25,
  peakSpacing: 0.6,
  prominence: 0.35,
  irregularCv: 0.35,
} as const;

export interface RepCount {
  reps: number;
  confidence: 'high' | 'low';
  tutS: number;
  tempoS: number;
  intensityDrop: number | null;
  lastRepAt: number;
}

function findPeaks(x: readonly number[], minDistance: number, minProminence: number): number[] {
  const candidates: { i: number; h: number }[] = [];
  for (let i = 1; i < x.length - 1; i++) {
    const h = x[i] ?? 0;
    if (h <= (x[i - 1] ?? 0) || h < (x[i + 1] ?? 0)) continue;
    let leftMin = h;
    for (let j = i - 1; j >= 0 && (x[j] ?? 0) <= h; j--) leftMin = Math.min(leftMin, x[j] ?? 0);
    let rightMin = h;
    for (let j = i + 1; j < x.length && (x[j] ?? 0) <= h; j++) rightMin = Math.min(rightMin, x[j] ?? 0);
    if (h - Math.max(leftMin, rightMin) >= minProminence) candidates.push({ i, h });
  }
  const accepted: number[] = [];
  for (const c of [...candidates].sort((a, b) => b.h - a.h)) {
    if (accepted.every((i) => Math.abs(i - c.i) >= minDistance)) accepted.push(c.i);
  }
  return accepted.sort((a, b) => a - b);
}

function coefficientOfVariation(values: readonly number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  if (mean <= 0) return 0;
  const variance = values.reduce((a, v) => a + (v - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance) / mean;
}

function projected(s: Series, lo: number, hi: number, smooth: number, baseline: number): number[] {
  const sx = movingAverage(s.ax, smooth);
  const sy = movingAverage(s.ay, smooth);
  const sz = movingAverage(s.az, smooth);
  const bx = movingAverage(s.ax, baseline);
  const by = movingAverage(s.ay, baseline);
  const bz = movingAverage(s.az, baseline);
  const cols = [sx.slice(lo, hi).map((v, i) => v - (bx[lo + i] ?? 0)), sy.slice(lo, hi).map((v, i) => v - (by[lo + i] ?? 0)), sz.slice(lo, hi).map((v, i) => v - (bz[lo + i] ?? 0))];
  const axis = principalAxis(cols);
  const raw = (cols[0] ?? []).map((x, i) => x * (axis[0] ?? 0) + (cols[1]?.[i] ?? 0) * (axis[1] ?? 0) + (cols[2]?.[i] ?? 0) * (axis[2] ?? 0));
  const sign = percentile(raw, 0.9) >= percentile(raw.map((v) => -v), 0.9) ? 1 : -1;
  return raw.map((v) => sign * v);
}

export function countReps(seconds: readonly MotionSecond[], start: number, end: number): RepCount {
  const R = REP_COUNT;
  const tutS = Math.max(0, end - start);
  const none: RepCount = { reps: 0, confidence: 'low', tutS, tempoS: 0, intensityDrop: null, lastRepAt: start };
  const margin = R.gravityPeriods * R.periodMaxS;
  const s = seriesOf(seconds, start - margin, end + margin);
  if (s === null) return none;
  const lo = lowerIndex(s.time, start);
  const hi = lowerIndex(s.time, end);
  if (hi - lo < 2) return none;

  const smooth = Math.max(1, Math.round(R.smoothS * s.rate));
  const first = projected(s, lo, hi, smooth, Math.round(C.gravityWindowS * s.rate));
  const lag = periodSamples(first, Math.round(R.minRepGapS * s.rate), Math.round(R.periodMaxS * s.rate), C.periodMinAcf);
  const periodS = lag === null ? null : lag / s.rate;
  const baselineS = Math.max(C.gravityWindowS, R.gravityPeriods * (periodS ?? 0));
  const signal = periodS === null ? first : projected(s, lo, hi, smooth, Math.round(baselineS * s.rate));

  const scale = percentile(signal.map(Math.abs), 0.9);
  const spacing = Math.round(Math.max(R.minRepGapS, R.peakSpacing * (periodS ?? 0)) * s.rate);
  const up = findPeaks(signal, spacing, R.prominence * scale);
  const flipped = signal.map((v) => -v);
  const down = findPeaks(flipped, spacing, R.prominence * scale);
  const useDown = down.length > up.length;
  const peaks = useDown ? down : up;
  const oriented = useDown ? flipped : signal;
  const reps = peaks.length;
  if (reps === 0) return none;

  const times = peaks.map((k) => s.time[lo + k] ?? start);
  const gaps = times.slice(1).map((t, i) => t - (times[i] ?? t));
  const heights = peaks.map((k) => oriented[k] ?? 0);
  const firstH = ((heights[0] ?? 0) + (heights[1] ?? heights[0] ?? 0)) / 2;
  const lastH = ((heights[reps - 2] ?? heights[reps - 1] ?? 0) + (heights[reps - 1] ?? 0)) / 2;
  const lastPeak = times[reps - 1] ?? start;
  return {
    reps,
    confidence: periodS === null || coefficientOfVariation(gaps) > R.irregularCv ? 'low' : 'high',
    tutS,
    tempoS: tutS / reps,
    intensityDrop: reps >= 2 && firstH > 0 ? 1 - lastH / firstH : null,
    lastRepAt: Math.min(end, lastPeak + (periodS ?? 0) / 2),
  };
}

export interface FoundSet {
  start: number;
  end: number;
  count: RepCount;
}

export interface SetScan {
  sets: FoundSet[];
  cursor: number;
}

interface Candidate {
  start: number;
  lastLift: number;
}

export function findSets(seconds: readonly MotionSecond[], from: number, to: number, stepTimes: readonly number[], closeAt?: number): SetScan {
  const windows = motionWindows(seconds, from, to, stepTimes, from - C.quietLookbackS);
  const sets: FoundSet[] = [];
  let open: Candidate | null = null;
  let missingSince: number | null = null;

  const close = (c: Candidate, at: number): void => {
    const end = Math.min(c.lastLift, at);
    if (end - c.start < C.minSetS) return;
    const count = countReps(seconds, c.start, end);
    if (count.reps < C.minReps) return;
    sets.push({ start: c.start, end: count.lastRepAt + C.endTrimS, count });
  };

  for (const w of windows) {
    if (!w.present) {
      missingSince ??= w.start;
      if (open !== null && w.end - missingSince >= C.bridgeGapS) {
        close(open, missingSince);
        open = null;
      }
      continue;
    }
    missingSince = null;
    if (w.walking) {
      if (open !== null) close(open, open.lastLift);
      open = null;
      continue;
    }
    if (open !== null && w.end - open.start > C.maxSetS) {
      close(open, open.lastLift);
      open = null;
    }
    if (w.score >= C.liftingScore) {
      if (open === null) open = { start: w.start, lastLift: w.end };
      else open.lastLift = w.end;
    } else if (open !== null && w.end - open.lastLift >= C.closeSilenceS) {
      close(open, open.lastLift);
      open = null;
    }
  }

  if (open !== null && closeAt !== undefined) {
    close(open, closeAt);
    open = null;
  }
  return { sets, cursor: open?.start ?? to };
}
