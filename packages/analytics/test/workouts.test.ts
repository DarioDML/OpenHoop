import { describe, expect, it } from 'vitest';
import {
  ALGO,
  CADENCE_BRISK_SPM,
  CADENCE_VIGOROUS_SPM,
  WORKOUT_ACTIVE_SHARE,
  WORKOUT_CADENCE_SHARE,
  WORKOUT_KIND_SHARE,
  WORKOUT_MERGE_GAP_S,
  WORKOUT_MOTION_FLOOR_G,
  WORKOUT_MOTION_RATIO,
  WORKOUT_RUN_SPM,
  detectWorkoutsV2,
} from '../src';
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
    expect(ALGO.workouts).toBe('workouts.bouts@4');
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

  it('uses the bout constants', () => {
    expect([WORKOUT_MERGE_GAP_S, WORKOUT_ACTIVE_SHARE]).toEqual([300, 0.6]);
  });

  it('a heart-rate stretch just under ten minutes that runs into a brisk walk is one workout', () => {
    const { samples, marks } = day([
      awake(3_600),
      { seconds: 300, hr: 110, spm: 115, motion: 0.2 },
      { seconds: 240, hr: 150, spm: 120, motion: 0.3 },
      { seconds: 330, hr: 150, spm: 40, motion: 0.3 },
      awake(3_600),
    ]);
    const w = detectWorkoutsV2(samples, REST, MAX, null, []);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ start: marks[1], end: (marks[4] ?? 0) - 1, trigger: 'hr+cadence', possible: false });
  });

  it('two brisk walks of 7 and 8 minutes with 3 minutes between them are one workout', () => {
    const walk = (seconds: number): Part => ({ seconds, hr: 105, spm: 112, motion: 0.2 });
    const { samples, marks } = day([awake(3_600), walk(420), { seconds: 180, hr: 90, spm: 30, motion: 0.05 }, walk(480), awake(3_600)]);
    const w = detectWorkoutsV2(samples, REST, MAX, null, []);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ start: marks[1], end: (marks[4] ?? 0) - 1, trigger: 'cadence', possible: false });
  });

  it('pieces further apart than the merge gap stay apart', () => {
    const walk = (seconds: number): Part => ({ seconds, hr: 105, spm: 112, motion: 0.2 });
    const { samples } = day([awake(3_600), walk(420), awake(420), walk(480), awake(3_600)]);
    expect(detectWorkoutsV2(samples, REST, MAX, null, [])).toEqual([]);
  });

  it('short pieces with long idle gaps between them are not one workout', () => {
    const walk: Part = { seconds: 180, hr: 105, spm: 112, motion: 0.2 };
    const idle: Part = { seconds: 290, hr: 75, spm: 0, motion: 0.02 };
    const { samples } = day([awake(3_600), walk, idle, walk, idle, walk, awake(3_600)]);
    expect(detectWorkoutsV2(samples, REST, MAX, null, [])).toEqual([]);
  });

  it('a long workout is kept whole when idle pieces around it are too sparse to join', () => {
    const blip: Part = { seconds: 70, hr: 150, spm: 0, motion: 0.02 };
    const { samples, marks } = day([
      awake(3_600),
      blip,
      awake(290),
      blip,
      awake(290),
      { seconds: 1_200, hr: 160, spm: 160, motion: 0.4 },
      awake(3_600),
    ]);
    const w = detectWorkoutsV2(samples, REST, MAX, null, []);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ trigger: 'hr+cadence' });
    expect(w[0]?.end).toBe((marks[6] ?? 0) - 1);
    expect(w[0]?.start).toBeGreaterThanOrEqual(marks[3] ?? 0);
  });

  it('heart rate alone across a short pause is still a possible workout', () => {
    const seated: Part = { seconds: 360, hr: 150, spm: 0, motion: 0.01 };
    const { samples, marks } = day([awake(3_600), seated, { seconds: 200, hr: 80, spm: 0, motion: 0.01 }, seated, awake(3_600)]);
    const w = detectWorkoutsV2(samples, REST, MAX, null, []);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ start: marks[1], end: (marks[4] ?? 0) - 1, trigger: 'hr', possible: true });
  });

  it('never finds a workout inside sleep', () => {
    const restless: Part = { seconds: 1_800, hr: 150, spm: 110, motion: 0.2 };
    const { samples, marks } = day([awake(3_600), restless, awake(3_600)]);
    const sleep = [{ start: marks[1] ?? 0, end: (marks[2] ?? 0) - 1 }];
    expect(detectWorkoutsV2(samples, REST, MAX, null, sleep)).toEqual([]);
  });

  it('does not join a walk before sleep with one after it', () => {
    const walk = (seconds: number): Part => ({ seconds, hr: 105, spm: 112, motion: 0.2 });
    const { samples, marks } = day([awake(3_600), walk(420), { seconds: 120, hr: 55, spm: 0, motion: 0.001 }, walk(420), awake(3_600)]);
    const sleep = [{ start: marks[2] ?? 0, end: (marks[3] ?? 0) - 1 }];
    expect(detectWorkoutsV2(samples, REST, MAX, null, sleep)).toEqual([]);
    expect(detectWorkoutsV2(samples, REST, MAX, null, [])).toHaveLength(1);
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

describe('workout kind from cadence', () => {
  const walk = (seconds: number): Part => ({ seconds, hr: 112, spm: 116, motion: 0.2 });
  const jog = (seconds: number): Part => ({ seconds, hr: 162, spm: 164, motion: 0.4 });
  const kinds = (parts: readonly Part[]): (string | null)[] => detectWorkoutsV2(day([awake(3_600), ...parts, awake(3_600)]).samples, REST, MAX, null, []).map((w) => w.kind);

  it('uses the kind constants', () => {
    expect([WORKOUT_RUN_SPM, WORKOUT_KIND_SHARE, CADENCE_BRISK_SPM]).toEqual([140, 0.6, 100]);
    expect(WORKOUT_RUN_SPM).toBeGreaterThan(CADENCE_VIGOROUS_SPM);
  });

  it('a steady brisk walk is walking', () => {
    expect(kinds([walk(1_500)])).toEqual(['walking']);
  });

  it('a run is running', () => {
    expect(kinds([jog(1_500)])).toEqual(['running']);
  });

  it('a fast walk below the running line is still walking', () => {
    expect(kinds([{ seconds: 1_500, hr: 125, spm: 134, motion: 0.25 }])).toEqual(['walking']);
  });

  it('a walk with a short jog is walking', () => {
    expect(kinds([walk(900), jog(300), walk(900)])).toEqual(['walking']);
  });

  it('a run with walking breaks is running', () => {
    expect(kinds([jog(360), walk(120), jog(360), walk(120), jog(360), walk(120), jog(360)])).toEqual(['running']);
  });

  it('half walking and half running gets no kind', () => {
    expect(kinds([walk(900), jog(900)])).toEqual([null]);
  });

  it('a heart-rate-only bout never gets a kind', () => {
    const w = detectWorkoutsV2(day([awake(3_600), { seconds: 1_200, hr: 160, spm: 0, motion: 0.01 }, awake(3_600)]).samples, REST, MAX, null, []);
    expect(w).toEqual([expect.objectContaining({ possible: true, kind: null })]);
  });

  it('a bout with almost no steps gets no kind', () => {
    expect(kinds([{ seconds: 1_800, hr: 150, spm: 12, motion: 0.06 }])).toEqual([null]);
  });

  it('a bout with too few minutes that have steps gets no kind', () => {
    const { samples } = day([awake(3_600), jog(1_200), awake(3_600)]);
    const start = T0 + 3_600;
    const gappy = samples.map((s) => (s.t >= start + 300 && s.t < start + 1_200 ? { ...s, steps: null } : s));
    const w = detectWorkoutsV2(gappy, REST, MAX, null, []);
    expect(w).toHaveLength(1);
    expect(w[0]?.kind).toBeNull();
  });

  it('a bout whose measured minutes are mostly a run is running even with some missing minutes', () => {
    const { samples } = day([awake(3_600), jog(1_800), awake(3_600)]);
    const start = T0 + 3_600;
    const gappy = samples.map((s) => (s.t >= start + 600 && s.t < start + 840 ? { ...s, steps: null } : s));
    expect(detectWorkoutsV2(gappy, REST, MAX, null, []).map((w) => w.kind)).toEqual(['running']);
  });
});
