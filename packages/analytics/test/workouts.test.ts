import { describe, expect, it } from 'vitest';
import { ALGO, WORKOUT_CADENCE_SHARE, WORKOUT_MOTION_FLOOR_G, WORKOUT_MOTION_RATIO, detectWorkoutsV2 } from '../src';
import type { Sample } from '../src';
import { sample } from './helpers';

const T0 = 1_764_000_000;
const REST = 60;
const MAX = 190;

interface Part {
  seconds: number;
  hr: number;
  spm: number;
  motion: number;
}

function day(parts: readonly Part[]): { samples: Sample[]; marks: number[] } {
  const samples: Sample[] = [];
  const marks: number[] = [];
  let t = T0;
  let steps = 0;
  for (const p of parts) {
    marks.push(t);
    for (let k = 0; k < p.seconds; k++) {
      steps += p.spm / 60;
      samples.push(sample(t, { hr: p.hr, steps: Math.floor(steps), motionG: p.motion }));
      t++;
    }
  }
  return { samples, marks };
}

const awake = (seconds: number): Part => ({ seconds, hr: 70, spm: 0, motion: 0.02 });

describe('automatic workouts version 2', () => {
  it('uses the corroboration constants and the new id', () => {
    expect([WORKOUT_CADENCE_SHARE, WORKOUT_MOTION_RATIO, WORKOUT_MOTION_FLOOR_G]).toEqual([0.5, 2, 0.015]);
    expect(ALGO.workouts).toBe('workouts.hrr50@2');
  });

  it('a seated heart-rate rise without motion or cadence is a possible workout', () => {
    const { samples, marks } = day([awake(3_600), { seconds: 900, hr: 160, spm: 0, motion: 0.01 }, awake(3_600)]);
    const w = detectWorkoutsV2(samples, REST, MAX, null, []);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ start: marks[1], end: (marks[2] ?? 0) - 1, trigger: 'hr', possible: true, maxHr: 160 });
  });

  it('a run at 160 steps/min is a workout (hr+cadence)', () => {
    const { samples } = day([awake(3_600), { seconds: 1_200, hr: 165, spm: 160, motion: 0.4 }, awake(3_600)]);
    expect(detectWorkoutsV2(samples, REST, MAX, null, [])).toEqual([expect.objectContaining({ trigger: 'hr+cadence', possible: false })]);
  });

  it('cycling with motion but no cadence is a workout (hr+motion)', () => {
    const { samples } = day([awake(3_600), { seconds: 1_800, hr: 150, spm: 0, motion: 0.06 }, awake(3_600)]);
    expect(detectWorkoutsV2(samples, REST, MAX, null, [])).toEqual([expect.objectContaining({ trigger: 'hr+motion', possible: false })]);
  });

  it('motion below the floor does not corroborate even at twice the awake median', () => {
    const quiet: Part = { seconds: 3_600, hr: 70, spm: 0, motion: 0.005 };
    const { samples } = day([quiet, { seconds: 900, hr: 150, spm: 0, motion: 0.012 }, quiet]);
    expect(detectWorkoutsV2(samples, REST, MAX, null, [])).toEqual([expect.objectContaining({ trigger: 'hr', possible: true })]);
  });

  it('takes the awake median outside sleep', () => {
    const asleep: Part = { seconds: 7_200, hr: 55, spm: 0, motion: 0.001 };
    const { samples, marks } = day([asleep, awake(600), { seconds: 900, hr: 150, spm: 0, motion: 0.03 }, awake(600)]);
    const sleep = [{ start: marks[0] ?? 0, end: (marks[1] ?? 0) - 1 }];
    expect(detectWorkoutsV2(samples, REST, MAX, null, sleep)).toEqual([expect.objectContaining({ trigger: 'hr', possible: true })]);
    expect(detectWorkoutsV2(samples, REST, MAX, null, [])).toEqual([expect.objectContaining({ trigger: 'hr+motion' })]);
  });

  it('a 15-minute brisk walk below 50 % of reserve is a cadence workout', () => {
    const { samples, marks } = day([awake(3_600), { seconds: 900, hr: 110, spm: 112, motion: 0.2 }, awake(3_600)]);
    const w = detectWorkoutsV2(samples, REST, MAX, null, []);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ start: marks[1], end: (marks[2] ?? 0) - 1, trigger: 'cadence', possible: false, avgHr: 110, maxHr: 110 });
    expect(w[0]?.zoneSeconds.reduce((a, b) => a + b, 0)).toBe(900);
  });

  it('a 9-minute walk is not', () => {
    const { samples } = day([awake(3_600), { seconds: 540, hr: 110, spm: 112, motion: 0.2 }, awake(3_600)]);
    expect(detectWorkoutsV2(samples, REST, MAX, null, [])).toEqual([]);
  });

  it('a walk inside a heart-rate workout is not counted twice', () => {
    const { samples } = day([
      awake(3_600),
      { seconds: 300, hr: 110, spm: 115, motion: 0.2 },
      { seconds: 900, hr: 150, spm: 120, motion: 0.3 },
      { seconds: 300, hr: 110, spm: 115, motion: 0.2 },
      awake(3_600),
    ]);
    const w = detectWorkoutsV2(samples, REST, MAX, null, []);
    expect(w.map((x) => x.trigger)).toEqual(['hr+cadence']);
  });
});
