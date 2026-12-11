import { describe, expect, it } from 'vitest';
import { motionWindows } from '../src/autoSets';
import { lift, still, walk } from './support/motionSignal';

describe('motionWindows', () => {
  it('scores a slow press as lifting', () => {
    const w = motionWindows(lift({ start: 0, reps: 5, periodS: 3, tiltDeg: 40 }), 0, 15, []);
    expect(w.filter((x) => x.score >= 0.5).length).toBeGreaterThanOrEqual(24);
  });

  it('does not score walking as lifting', () => {
    const w = motionWindows(walk({ start: 0, seconds: 30 }), 0, 30, []);
    expect(w.every((x) => x.score < 0.5)).toBe(true);
  });

  it('does not score a still wrist', () => {
    expect(motionWindows(still({ start: 0, seconds: 20 }), 0, 20, []).every((x) => x.score < 0.5)).toBe(true);
  });

  it('zeroes the score when the band counted steps nearby', () => {
    const w = motionWindows(lift({ start: 0, reps: 5, periodS: 3, tiltDeg: 40 }), 0, 15, [7]);
    expect(w.filter((x) => x.start >= 4 && x.end <= 10).every((x) => x.stepped && x.score === 0)).toBe(true);
  });

  it('gives 0.5 s windows covering the span', () => {
    const w = motionWindows(still({ start: 10, seconds: 4 }), 10, 14, []);
    expect(w.map((x) => x.start)).toEqual([10, 10.5, 11, 11.5, 12, 12.5, 13, 13.5]);
  });
});
