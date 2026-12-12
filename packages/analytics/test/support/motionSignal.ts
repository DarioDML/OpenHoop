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
export function lift(opts: { start: number; reps: number; periodS: number | readonly number[]; tiltDeg: number; rateHz?: number; seed?: number }): MotionSecond[] {
  const { start, reps, periodS, tiltDeg } = opts;
  const rateHz = opts.rateHz ?? DEFAULT_RATE_HZ;
  const starts: number[] = [0];
  for (let i = 0; i < reps; i++) starts.push((starts[i] ?? 0) + (typeof periodS === 'number' ? periodS : (periodS[i] ?? 3)));
  const active = starts[reps] ?? 0;
  const base = 20;
  return seconds(start, Math.ceil(active), rateHz, opts.seed ?? start + 1, (tau) => {
    if (tau >= active) return { accel: gravityAt(base), gyro: [0, 0, 0] };
    const rep = Math.max(0, starts.findLastIndex((s) => s <= tau));
    const from = starts[rep] ?? 0;
    const w = (2 * Math.PI) / ((starts[rep + 1] ?? active) - from);
    const phase = w * (tau - from);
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

/** The pose moves from one point to the next, each in its own time. */
function between(points: readonly { at: number; pitch: number; roll: number }[], tau: number): Vec {
  const next = Math.max(1, points.findIndex((p) => p.at > tau));
  const a = points[next - 1] ?? { at: 0, pitch: 0, roll: 0 };
  const b = points[next] ?? a;
  const u = b.at > a.at ? Math.min(1, Math.max(0, (tau - a.at) / (b.at - a.at))) : 1;
  const ease = (1 - Math.cos(Math.PI * u)) / 2;
  const pitch = ((a.pitch + (b.pitch - a.pitch) * ease) * Math.PI) / 180;
  const roll = ((a.roll + (b.roll - a.roll) * ease) * Math.PI) / 180;
  return [-Math.sin(pitch), Math.cos(pitch) * Math.sin(roll), Math.cos(pitch) * Math.cos(roll)];
}

/** Resting with a busy hand: a drink, a phone, a towel. Large movements, never the same one twice. */
export function fidget(opts: { start: number; seconds: number; seed: number; rateHz?: number }): MotionSecond[] {
  const next = prng(opts.seed * 101);
  const points = [{ at: 0, pitch: 0, roll: 0 }];
  for (let at = 0; at < opts.seconds; ) {
    at += 0.6 + 3 * (next() + 0.5);
    points.push({ at, pitch: 130 * next(), roll: 160 * next() });
  }
  return seconds(opts.start, opts.seconds, opts.rateHz ?? DEFAULT_RATE_HZ, opts.seed, (tau) => ({ accel: between(points, tau), gyro: [0, 0, 0] }));
}

/** Fetching plates: walk over, pick one up, walk back, slide it on. Every trip takes its own time. */
export function carry(opts: { start: number; trips: number; seed: number }): MotionSecond[] {
  const next = prng(opts.seed * 313);
  const parts: MotionSecond[][] = [];
  let at = opts.start;
  for (let i = 0; i < opts.trips; i++) {
    const steps = 4 + Math.round(4 * (next() + 0.5));
    const hands = 4 + Math.round(6 * (next() + 0.5));
    parts.push(walk({ start: at, seconds: steps, seed: opts.seed + i }), fidget({ start: at + steps, seconds: hands, seed: opts.seed * 50 + i }));
    at += steps + hands;
  }
  return concat(...parts);
}

export function concat(...parts: MotionSecond[][]): MotionSecond[] {
  return parts.flat().sort((a, b) => a.t - b.t);
}
