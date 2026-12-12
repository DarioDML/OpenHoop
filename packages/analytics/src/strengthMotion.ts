import { ALGO } from './types';

export const STRENGTH_MOTION = {
  algo: ALGO.strengthMotion,
  gravityWindowS: 3,
  searchS: 120,
  activityFloorG: 0.02,
  ecgMovementPercentile: 0.75,
  minReps: 2,
} as const;

export const MIN_BOUT_LOW_MOTION_S = 12;
export const LIVE_SETTLE_MS = 1000;
export const POST_REP_BUFFER_MS = 500;
export const RECOMMENDED_MIN_REPS = 3;

type Axes = [number[], number[], number[]];

export type StrapPlacement = 'wrist' | 'bicep' | 'torso' | 'leg';

export interface SensorOrientation {
  wrist: 'left' | 'right';
  face: 'top' | 'bottom';
  placement: StrapPlacement;
}

export function lowConfidenceReps(reps: number | null): boolean {
  return reps !== null && reps >= STRENGTH_MOTION.minReps && reps < RECOMMENDED_MIN_REPS;
}

export function liveBoutSettled(boutEndS: number, nowMs: number): boolean {
  return boutEndS * 1000 + POST_REP_BUFFER_MS + LIVE_SETTLE_MS <= nowMs;
}

export interface MotionSecond {
  t: number;
  rateHz: number;
  accel: Axes;
  gyro: Axes;
}

interface Series {
  time: number[];
  dx: number[];
  dy: number[];
  dz: number[];
}

const C = STRENGTH_MOTION;

function movingAverage(x: readonly number[], window: number): number[] {
  const n = x.length;
  const half = Math.max(0, Math.floor(window / 2));
  const prefix = new Array<number>(n + 1).fill(0);
  for (let i = 0; i < n; i++) prefix[i + 1] = (prefix[i] ?? 0) + (x[i] ?? 0);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const from = Math.max(0, i - half);
    const to = Math.min(n, i + half + 1);
    out.push(((prefix[to] ?? 0) - (prefix[from] ?? 0)) / (to - from));
  }
  return out;
}

function finite(v: number | undefined): number {
  return v !== undefined && Number.isFinite(v) ? v : 0;
}

function seriesBetween(seconds: readonly MotionSecond[], from: number, to: number): Series | null {
  const inRange = seconds.filter((s) => s.t + 1 > from && s.t < to).sort((a, b) => a.t - b.t);
  const first = inRange[0];
  if (first === undefined) return null;
  const rate = Math.max(1, first.rateHz);
  const time: number[] = [];
  const ax: number[] = [];
  const ay: number[] = [];
  const az: number[] = [];
  for (const s of inRange) {
    const n = s.accel[0].length;
    for (let i = 0; i < n; i++) {
      time.push(s.t + i / rate);
      ax.push(finite(s.accel[0][i]));
      ay.push(finite(s.accel[1][i]));
      az.push(finite(s.accel[2][i]));
    }
  }
  const window = Math.round(C.gravityWindowS * rate);
  const gx = movingAverage(ax, window);
  const gy = movingAverage(ay, window);
  const gz = movingAverage(az, window);
  return {
    time,
    dx: ax.map((v, i) => v - (gx[i] ?? 0)),
    dy: ay.map((v, i) => v - (gy[i] ?? 0)),
    dz: az.map((v, i) => v - (gz[i] ?? 0)),
  };
}

export function wristMovementG(seconds: readonly MotionSecond[], from: number, to: number): number | null {
  const s = seriesBetween(seconds, from - C.gravityWindowS, to + C.gravityWindowS);
  if (s === null) return null;
  const perSecond = new Map<number, { sum: number; n: number }>();
  s.time.forEach((t, i) => {
    if (t < from || t > to) return;
    const bucket = perSecond.get(Math.floor(t)) ?? { sum: 0, n: 0 };
    bucket.sum += (s.dx[i] ?? 0) ** 2 + (s.dy[i] ?? 0) ** 2 + (s.dz[i] ?? 0) ** 2;
    bucket.n += 1;
    perSecond.set(Math.floor(t), bucket);
  });
  const rms = [...perSecond.values()].map((b) => Math.sqrt(b.sum / b.n)).sort((a, b) => a - b);
  if (rms.length === 0) return null;
  return rms[Math.ceil(rms.length * C.ecgMovementPercentile) - 1] ?? null;
}

export function longestQuietS(seconds: readonly MotionSecond[], from: number, to: number): number {
  const s = seriesBetween(seconds, from - C.gravityWindowS, to + C.gravityWindowS);
  if (s === null) return 0;
  const perSecond = new Map<number, { sum: number; n: number }>();
  s.time.forEach((t, i) => {
    if (t < from || t >= to) return;
    const key = Math.floor(t);
    const bucket = perSecond.get(key) ?? { sum: 0, n: 0 };
    bucket.sum += (s.dx[i] ?? 0) ** 2 + (s.dy[i] ?? 0) ** 2 + (s.dz[i] ?? 0) ** 2;
    bucket.n += 1;
    perSecond.set(key, bucket);
  });
  let best = 0;
  let run = 0;
  let last: number | null = null;
  for (const t of [...perSecond.keys()].sort((a, b) => a - b)) {
    const bucket = perSecond.get(t);
    const quiet = bucket !== undefined && Math.sqrt(bucket.sum / bucket.n) < C.activityFloorG;
    run = quiet ? (last !== null && t === last + 1 && run > 0 ? run + 1 : 1) : 0;
    last = t;
    best = Math.max(best, run);
  }
  return best;
}

export function isLowMotionHold(seconds: readonly MotionSecond[], from: number, to: number): boolean {
  return longestQuietS(seconds, from, to) >= MIN_BOUT_LOW_MOTION_S;
}
