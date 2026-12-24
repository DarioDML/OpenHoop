import { describe, expect, it } from 'vitest';
import { minuteMotion, movingMinutes } from '../src';
import { sample } from './helpers';

const FROM = 1_764_000_000;

function still(minutes: number, motionG: number | null) {
  return Array.from({ length: minutes * 60 }, (_, i) => sample(FROM + i, { hr: 70, motionG }));
}

describe('minuteMotion', () => {
  it('averages the motion of each minute', () => {
    const samples = still(2, 0.1).map((s, i) => (i >= 60 ? { ...s, motionG: i % 2 === 0 ? 0.2 : 0.4 } : s));
    const [first, second] = minuteMotion(samples, FROM, FROM + 120);
    expect(first).toBeCloseTo(0.1, 9);
    expect(second).toBeCloseTo(0.3, 9);
  });

  it('gives null for a minute with under 30 measured seconds', () => {
    const samples = still(2, 0.1).map((s, i) => (i >= 60 && i % 60 >= 29 ? { ...s, motionG: null } : s));
    expect(minuteMotion(samples, FROM, FROM + 180)).toEqual([expect.closeTo(0.1, 9), null, null]);
  });

  it('leaves out minutes that lie mostly in sleep', () => {
    const asleep = [{ start: FROM + 85, end: FROM + 145 }];
    expect(minuteMotion(still(4, 0.2), FROM, FROM + 240, asleep).map((g) => g === null)).toEqual([false, true, false, false]);
  });
});

describe('movingMinutes', () => {
  it('counts a minute on its 3-minute mean motion', () => {
    expect(movingMinutes([0.02, 0.5, 0.5, 0.02, 0.02], [])).toEqual({ moving: 2, measured: 5 });
    expect(movingMinutes([0.02, 0.02, 0.8, 0.02, 0.02], [])).toEqual({ moving: 0, measured: 5 });
    expect(movingMinutes([0.3], [])).toEqual({ moving: 1, measured: 1 });
  });

  it('counts a minute with 70 steps or more, and only minutes with motion', () => {
    expect(movingMinutes([0.1, 0.1, null], [70, 69, 120])).toEqual({ moving: 1, measured: 2 });
    expect(movingMinutes([null, null], [120, 120])).toEqual({ moving: 0, measured: 0 });
  });

  it('takes the minute itself for a neighbour without motion', () => {
    expect(movingMinutes([null, 0.35, null, 0.25, null], [])).toEqual({ moving: 1, measured: 2 });
  });
});
