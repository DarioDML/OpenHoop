import { describe, expect, it } from 'vitest';
import {
  HRR_EFFORT_RESERVE,
  HRR_HARD_WINDOW_S,
  HRR_HARD_ZONE,
  HRR_HARD_ZONE_S,
  HRR_MEAN_WINDOW_S,
  HRR_MIN_COVERAGE,
  HRR_MIN_GAP_S,
  HRR_OFFSETS_S,
  HRR_PEAK_WINDOW_S,
  HRR_STILL_MOTION_G,
  HRR_STILL_S,
  recoveryEvents,
} from '../src';
import type { Sample } from '../src';
import { sample } from './helpers';

const T0 = 1_764_000_000;
const REST = 50;
const MAX = 190;

interface Phase {
  seconds: number;
  hr: (k: number) => number | null;
  stepsPerS: number | null;
  motion: number | null;
}

function build(phases: readonly Phase[], start = T0): { samples: Sample[]; marks: number[] } {
  const samples: Sample[] = [];
  const marks: number[] = [];
  let t = start;
  let steps = 1_000;
  for (const p of phases) {
    marks.push(t);
    for (let k = 0; k < p.seconds; k++) {
      if (p.stepsPerS !== null) steps += p.stepsPerS;
      samples.push(sample(t, { hr: p.hr(k), steps: p.stepsPerS === null ? null : Math.floor(steps), motionG: p.motion }));
      t++;
    }
  }
  return { samples, marks };
}

const run = (seconds: number, hr = 170): Phase => ({ seconds, hr: () => hr, stepsPerS: 2.5, motion: 0.3 });
const recovery = (over: Partial<Phase> = {}): Phase => ({
  seconds: 131,
  hr: (k) => (k <= 60 ? 170 - 0.5 * k : k <= 120 ? 140 - (k - 60) / 3 : 120),
  stepsPerS: 0,
  motion: 0.02,
  ...over,
});

describe('heart-rate recovery', () => {
  it('uses the planned windows and thresholds', () => {
    expect([HRR_EFFORT_RESERVE, HRR_PEAK_WINDOW_S, HRR_MEAN_WINDOW_S, HRR_STILL_S, HRR_STILL_MOTION_G, HRR_MIN_COVERAGE, HRR_MIN_GAP_S]).toEqual([0.85, 30, 10, 120, 0.1, 0.95, 300]);
    expect(HRR_OFFSETS_S).toEqual([60, 120]);
    expect([HRR_HARD_ZONE, HRR_HARD_ZONE_S, HRR_HARD_WINDOW_S]).toEqual([4, 180, 600]);
  });

  it('finds one event after a hard effort and a still stop', () => {
    const { samples, marks } = build([{ seconds: 300, hr: () => 70, stepsPerS: 0, motion: 0.01 }, run(300), recovery(), { seconds: 200, hr: () => 100, stepsPerS: 0, motion: 0.02 }]);
    const events = recoveryEvents(samples, REST, MAX);
    expect(events).toHaveLength(1);
    const [event] = events;
    expect(event?.stopT).toBe(marks[2]);
    expect(event?.peakHr).toBeCloseTo(170, 9);
    expect(event?.hrr60).toBeCloseTo(170 - 140.4167, 3);
    expect(event?.hrr120).toBeCloseTo(170 - 120.5, 3);
    expect(Math.abs((event?.hrr60 ?? 0) - 30)).toBeLessThan(1);
    expect(Math.abs((event?.hrr120 ?? 0) - 50)).toBeLessThan(1);
  });

  it('no event when the wrist keeps moving', () => {
    expect(recoveryEvents(build([run(300), recovery({ motion: 0.25 })]).samples, REST, MAX)).toEqual([]);
    expect(recoveryEvents(build([run(300), recovery({ stepsPerS: 1 })]).samples, REST, MAX)).toEqual([]);
  });

  it('no event below 85 % of reserve', () => {
    expect(recoveryEvents(build([run(300, 160), recovery({ hr: (k) => 160 - k / 4 })]).samples, REST, MAX)).toEqual([]);
  });

  it('no event without 3 minutes in zone 4 or 5 before the stop', () => {
    const short = build([run(170, 120), run(170, 172), recovery()]);
    expect(recoveryEvents(short.samples, REST, MAX)).toEqual([]);
    const enough = build([run(170, 120), run(190, 172), recovery()]);
    expect(recoveryEvents(enough.samples, REST, MAX)).toHaveLength(1);
  });

  it('counts zone 4 from custom floors when they are set', () => {
    const { samples } = build([run(300, 165), recovery({ hr: (k) => 165 - k / 3 })]);
    expect(recoveryEvents(samples, 50, 180)).toHaveLength(1);
    expect(recoveryEvents(samples, 50, 180, [100, 120, 140, 170, 180])).toEqual([]);
  });

  it('no event with heart-rate gaps after the stop', () => {
    const gappy = recovery({ hr: (k) => (k >= 20 && k < 30 ? null : 170 - k / 3) });
    expect(recoveryEvents(build([run(300), gappy]).samples, REST, MAX)).toEqual([]);
  });

  it('no event without step data', () => {
    const noSteps: Phase[] = [{ ...run(300), stepsPerS: null }, recovery({ stepsPerS: null })];
    expect(recoveryEvents(build(noSteps).samples, REST, MAX)).toEqual([]);
  });

  it('two stops 3 minutes apart give one event', () => {
    const { samples, marks } = build([run(300), recovery({ seconds: 130 }), run(50), recovery()]);
    const events = recoveryEvents(samples, REST, MAX);
    expect(events.map((e) => e.stopT)).toEqual([marks[1]]);
  });

  it('two stops 6 minutes apart give two events', () => {
    const { samples, marks } = build([run(300), recovery({ seconds: 140 }), run(240), recovery()]);
    expect(recoveryEvents(samples, REST, MAX).map((e) => e.stopT)).toEqual([marks[1], marks[3]]);
  });

  it('needs a stop after movement', () => {
    const seated = build([{ seconds: 300, hr: () => 172, stepsPerS: 0, motion: 0.02 }, recovery()]);
    expect(recoveryEvents(seated.samples, REST, MAX)).toEqual([]);
  });
});
