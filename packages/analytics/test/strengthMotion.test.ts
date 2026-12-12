import { describe, expect, it } from 'vitest';
import {
  LIVE_SETTLE_MS,
  MIN_BOUT_LOW_MOTION_S,
  POST_REP_BUFFER_MS,
  RECOMMENDED_MIN_REPS,
  isLowMotionHold,
  liveBoutSettled,
  longestQuietS,
  lowConfidenceReps,
  wristMovementG,
} from '../src/index';
import type { MotionSecond } from '../src/index';

const T0 = 1_000;
const RATE = 100;
const LIFT_AXIS: [number, number, number] = [0.6, 0.3, 0.74];

type Segment =
  | { kind: 'walk'; s: number }
  | { kind: 'still'; s: number }
  | { kind: 'lift'; reps: number; periodS: number; ampG: number; decay?: number };

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648 - 0.5;
  };
}

function synthSession(segments: readonly Segment[]): MotionSecond[] {
  const noise = seeded(7);
  const norm = Math.hypot(...LIFT_AXIS);
  const u = LIFT_AXIS.map((v) => v / norm);
  const ax: number[] = [];
  const ay: number[] = [];
  const az: number[] = [];
  const gx: number[] = [];
  const gy: number[] = [];
  const gz: number[] = [];
  const push = (dyn: [number, number, number], gyro: [number, number, number]): void => {
    ax.push(dyn[0] + 0.005 * noise());
    ay.push(dyn[1] + 0.005 * noise());
    az.push(1 + dyn[2] + 0.005 * noise());
    gx.push(gyro[0] + 0.5 * noise());
    gy.push(gyro[1] + 0.5 * noise());
    gz.push(gyro[2] + 0.5 * noise());
  };
  for (const seg of segments) {
    if (seg.kind === 'still') {
      for (let i = 0; i < seg.s * RATE; i++) push([0, 0, 0], [0, 0, 0]);
    } else if (seg.kind === 'walk') {
      for (let i = 0; i < seg.s * RATE; i++) {
        const t = i / RATE;
        push([0.1 * Math.sin(2 * Math.PI * 0.9 * t), 0, 0.15 * Math.sin(2 * Math.PI * 1.8 * t)], [80 * Math.cos(2 * Math.PI * 0.9 * t), 0, 0]);
      }
    } else {
      const n = Math.round(seg.reps * seg.periodS * RATE);
      for (let i = 0; i < n; i++) {
        const t = i / RATE;
        const rep = Math.floor(t / seg.periodS);
        const a = seg.ampG * (seg.decay ?? 1) ** rep * Math.sin((2 * Math.PI * t) / seg.periodS);
        const w = 60 * Math.cos((2 * Math.PI * t) / seg.periodS);
        push([a * (u[0] ?? 0), a * (u[1] ?? 0), a * (u[2] ?? 0)], [w, 0.3 * w, 0]);
      }
    }
  }
  const seconds: MotionSecond[] = [];
  for (let s = 0; s * RATE < ax.length; s++) {
    const slice = (arr: number[]): number[] => arr.slice(s * RATE, (s + 1) * RATE);
    seconds.push({ t: T0 + s, rateHz: RATE, accel: [slice(ax), slice(ay), slice(az)], gyro: [slice(gx), slice(gy), slice(gz)] });
  }
  return seconds;
}

function jolt(seconds: readonly MotionSecond[], from: number, count: number, ampG: number): void {
  for (const second of seconds) {
    if (second.t < from || second.t >= from + count) continue;
    second.accel[0].forEach((v, i, axis) => {
      axis[i] = v + ampG * Math.sin((2 * Math.PI * 3 * i) / RATE);
    });
  }
}

function endOf(seconds: readonly MotionSecond[]): number {
  return (seconds[seconds.length - 1]?.t ?? T0) + 1;
}

describe('wrist movement', () => {
  it('is near zero for a still wrist and grows with motion', () => {
    const still = synthSession([{ kind: 'still', s: 40 }]);
    const moving = synthSession([{ kind: 'still', s: 5 }, { kind: 'lift', reps: 12, periodS: 2.5, ampG: 0.3 }, { kind: 'still', s: 5 }]);
    expect(wristMovementG(still, T0 + 5, T0 + 35)).toBeLessThan(0.01);
    expect(wristMovementG(moving, T0 + 5, T0 + 35)).toBeGreaterThan(0.15);
    expect(wristMovementG(still, T0 + 100, T0 + 130)).toBeNull();
  });

  it('stays still when the hand only settles in the first seconds', () => {
    const seconds = synthSession([{ kind: 'still', s: 40 }]);
    jolt(seconds, T0 + 5, 3, 0.5);
    expect(wristMovementG(seconds, T0 + 5, T0 + 35)).toBeLessThan(0.02);
  });

  it('is not still when the wrist moves for a third of the reading', () => {
    const seconds = synthSession([{ kind: 'still', s: 40 }]);
    jolt(seconds, T0 + 5, 10, 0.3);
    expect(wristMovementG(seconds, T0 + 5, T0 + 35)).toBeGreaterThan(0.08);
  });
});

describe('live and confidence limits', () => {
  it('has the owner-supplied values', () => {
    expect([MIN_BOUT_LOW_MOTION_S, LIVE_SETTLE_MS, POST_REP_BUFFER_MS, RECOMMENDED_MIN_REPS]).toEqual([12, 1000, 500, 3]);
  });

  it('flags two reps as less certain but keeps three and more', () => {
    expect(lowConfidenceReps(2)).toBe(true);
    expect(lowConfidenceReps(3)).toBe(false);
    expect(lowConfidenceReps(10)).toBe(false);
    expect(lowConfidenceReps(1)).toBe(false);
    expect(lowConfidenceReps(null)).toBe(false);
  });

  it('waits for the rep buffer and the settle time after a bout', () => {
    expect(liveBoutSettled(100, 101_499)).toBe(false);
    expect(liveBoutSettled(100, 101_500)).toBe(true);
  });

  it('measures the longest still stretch and calls 12 seconds a hold', () => {
    const seconds = synthSession([{ kind: 'walk', s: 10 }, { kind: 'still', s: 20 }, { kind: 'walk', s: 10 }]);
    const quiet = longestQuietS(seconds, T0, endOf(seconds));
    expect(quiet).toBeGreaterThanOrEqual(MIN_BOUT_LOW_MOTION_S);
    expect(quiet).toBeLessThanOrEqual(20);
    expect(isLowMotionHold(seconds, T0, endOf(seconds))).toBe(true);
    expect(isLowMotionHold(seconds, T0, T0 + 10)).toBe(false);
    expect(longestQuietS([], T0, T0 + 10)).toBe(0);
  });
});
