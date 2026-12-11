import type { MotionSecond } from '../../src/strengthMotion';

type Vec = [number, number, number];
type Sample = { accel: Vec; gyro: Vec };

const DEFAULT_RATE_HZ = 100;
const NOISE_G = 0.005;
const NOISE_DPS = 0.3;

function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296 - 0.5;
  };
}

function seconds(start: number, length: number, rateHz: number, seed: number, at: (tau: number) => Sample): MotionSecond[] {
  const noise = prng(seed);
  const out: MotionSecond[] = [];
  for (let s = 0; s < length; s++) {
    const accel: [number[], number[], number[]] = [[], [], []];
    const gyro: [number[], number[], number[]] = [[], [], []];
    for (let i = 0; i < rateHz; i++) {
      const sample = at(s + i / rateHz);
      for (let k = 0; k < 3; k++) {
        accel[k]?.push((sample.accel[k] ?? 0) + 2 * NOISE_G * noise());
        gyro[k]?.push((sample.gyro[k] ?? 0) + 2 * NOISE_DPS * noise());
      }
    }
    out.push({ t: start + s, rateHz, accel, gyro });
  }
  return out;
}

function gravityAt(angleDeg: number): Vec {
  const a = (angleDeg * Math.PI) / 180;
  return [-Math.sin(a), 0, Math.cos(a)];
}

/** A set of reps: the forearm tilts by `tiltDeg` and back once per rep, with the bar's vertical movement on top. */
export function lift(opts: { start: number; reps: number; periodS: number; tiltDeg: number; rateHz?: number; seed?: number }): MotionSecond[] {
  const { start, reps, periodS, tiltDeg } = opts;
  const rateHz = opts.rateHz ?? DEFAULT_RATE_HZ;
  const active = reps * periodS;
  const base = 20;
  const w = (2 * Math.PI) / periodS;
  return seconds(start, Math.ceil(active), rateHz, opts.seed ?? start + 1, (tau) => {
    if (tau >= active) return { accel: gravityAt(base), gyro: [0, 0, 0] };
    const phase = w * tau;
    const angle = base + (tiltDeg / 2) * (1 - Math.cos(phase));
    const g = gravityAt(angle);
    const lift = 0.08 * Math.sin(phase);
    const rate = (tiltDeg / 2) * w * Math.sin(phase);
    return { accel: [g[0] * (1 + lift), g[1], g[2] * (1 + lift)], gyro: [0, rate, 0] };
  });
}

/** Walking with the arm hanging: arm swing at half the step rate, a jolt with every step. */
export function walk(opts: { start: number; seconds: number; stepHz?: number; rateHz?: number; seed?: number }): MotionSecond[] {
  const stepHz = opts.stepHz ?? 1.8;
  const rateHz = opts.rateHz ?? DEFAULT_RATE_HZ;
  const swing = (2 * Math.PI * stepHz) / 2;
  return seconds(opts.start, opts.seconds, rateHz, opts.seed ?? opts.start + 7, (tau) => {
    const angle = -70 + 15 * Math.sin(swing * tau);
    const g = gravityAt(angle);
    const jolt = 0.25 * Math.max(0, Math.sin(2 * Math.PI * stepHz * tau)) ** 4;
    const rate = 15 * swing * Math.cos(swing * tau);
    return { accel: [g[0] * (1 + jolt), g[1], g[2] * (1 + jolt)], gyro: [0, rate, 0] };
  });
}

/** A wrist at rest. */
export function still(opts: { start: number; seconds: number; rateHz?: number; seed?: number }): MotionSecond[] {
  const rateHz = opts.rateHz ?? DEFAULT_RATE_HZ;
  return seconds(opts.start, opts.seconds, rateHz, opts.seed ?? opts.start + 13, () => ({ accel: gravityAt(20), gyro: [0, 0, 0] }));
}

export function concat(...parts: MotionSecond[][]): MotionSecond[] {
  return parts.flat().sort((a, b) => a.t - b.t);
}
