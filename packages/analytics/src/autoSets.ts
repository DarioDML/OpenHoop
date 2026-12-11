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
  stepGuardS: 3,
  liftingScore: 0.5,
} as const;

const C = AUTO_SETS;

export interface MotionWindow {
  start: number;
  end: number;
  present: boolean;
  movementG: number;
  tilt: [number, number, number];
  periodS: number | null;
  stepped: boolean;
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

export function motionWindows(seconds: readonly MotionSecond[], from: number, to: number, stepTimes: readonly number[]): MotionWindow[] {
  const margin = Math.max(C.gravityWindowS, C.periodSpanS / 2);
  const s = seriesOf(seconds, from - margin, to + margin);
  const starts: number[] = [];
  for (let t = from; t + C.windowS <= to + 1e-9; t += C.windowS) starts.push(Math.round(t * 1000) / 1000);
  if (s === null) return starts.map((start) => emptyWindow(start, stepTimes));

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
      periodS: periodAround(low, start + C.windowS / 2),
      stepped: steppedNear(stepTimes, start, end),
      score: 0,
    };
  });

  const present = windows.filter((w) => w.present).map((w) => w.movementG);
  const quiet = Math.min(C.activityCeilingG, Math.max(C.activityFloorG, C.activityRatio * percentile(present, C.quietPercentile)));
  return windows.map((w) => ({ ...w, score: scoreOf(w, quiet) }));
}

function emptyWindow(start: number, stepTimes: readonly number[]): MotionWindow {
  const end = start + C.windowS;
  return { start, end, present: false, movementG: 0, tilt: [0, 0, 1], periodS: null, stepped: steppedNear(stepTimes, start, end), score: 0 };
}

function steppedNear(stepTimes: readonly number[], start: number, end: number): boolean {
  return stepTimes.some((t) => t >= start - C.stepGuardS && t <= end + C.stepGuardS);
}

function periodAround(low: { time: number[]; ax: number[]; ay: number[]; az: number[] }, centre: number): number | null {
  const lo = lowerIndex(low.time, centre - C.periodSpanS / 2);
  const hi = lowerIndex(low.time, centre + C.periodSpanS / 2);
  if (hi - lo < C.periodRateHz * 2) return null;
  const cols = [low.ax.slice(lo, hi), low.ay.slice(lo, hi), low.az.slice(lo, hi)];
  const axis = principalAxis(cols);
  const signal = (cols[0] ?? []).map((x, i) => x * (axis[0] ?? 0) + (cols[1]?.[i] ?? 0) * (axis[1] ?? 0) + (cols[2]?.[i] ?? 0) * (axis[2] ?? 0));
  const lag = periodSamples(signal, Math.round(C.periodMinLagS * C.periodRateHz), Math.round(C.periodMaxLagS * C.periodRateHz), C.periodMinAcf);
  return lag === null ? null : lag / C.periodRateHz;
}

function scoreOf(w: MotionWindow, quiet: number): number {
  if (!w.present || w.stepped || w.movementG <= quiet) return 0;
  if (w.periodS !== null && w.periodS < C.minRepPeriodS) return 0;
  return Math.min(1, w.movementG / (2 * quiet));
}
