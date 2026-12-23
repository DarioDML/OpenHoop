import { describe, expect, it } from 'vitest';
import { AUTO_SETS, findSets, matchSets } from '../src/autoSets';
import type { FoundSet } from '../src/autoSets';
import type { MotionSecond } from '../src/strengthMotion';
import { carry, concat, fidget, lift, still, walk } from './support/motionSignal';

const press = (start: number, reps = 5): MotionSecond[] => lift({ start, reps, periodS: 3, tiltDeg: 40 });
const repsOf = (seconds: readonly MotionSecond[]): number[] => findSets(seconds).sets.map((s) => s.count.reps);

describe('findSets', () => {
  it.each([
    [5, 3],
    [8, 2],
    [5, 4],
    [10, 2.5],
    [4, 5],
  ])('counts %i reps of %f s each', (reps, periodS) => {
    const s = concat(still({ start: 0, seconds: 10 }), lift({ start: 10, reps, periodS, tiltDeg: 40 }), still({ start: 10 + Math.ceil(reps * periodS), seconds: 20 }));
    const { sets } = findSets(s);
    expect(sets.map((x) => x.count.reps)).toEqual([reps]);
    expect(Math.abs((sets[0]?.start ?? 0) - 10)).toBeLessThanOrEqual(1.5);
    expect(sets[0]?.count.tempoS).toBeCloseTo(periodS, 0);
    expect(sets[0]?.count.confidence).toBe('high');
  });

  it('counts fast reps, down to about 1.4 s each', () => {
    const fast = (periodS: number) => concat(still({ start: 0, seconds: 10 }), lift({ start: 10, reps: 10, periodS, tiltDeg: 40 }), still({ start: 10 + Math.ceil(10 * periodS), seconds: 20 }));
    expect(repsOf(fast(1.5))).toEqual([10]);
    expect(repsOf(fast(1.2))).toEqual([]);
  });

  it('keeps the last, sloppier reps of a set', () => {
    const s = concat(still({ start: 0, seconds: 10 }), lift({ start: 10, reps: 6, periodS: 3, tiltDeg: 40 }), lift({ start: 28, reps: 2, periodS: 3, tiltDeg: 28 }), still({ start: 34, seconds: 20 }));
    expect(repsOf(s)).toEqual([8]);
  });

  it('finds the sets between rest and walking, and nothing else', () => {
    const s = concat(press(0), still({ start: 15, seconds: 60 }), walk({ start: 75, seconds: 20 }), press(95), still({ start: 110, seconds: 60 }), press(170), still({ start: 185, seconds: 30 }));
    expect(repsOf(s)).toEqual([5, 5, 5]);
  });

  it.each([1.6, 1.8, 2, 2.2])('never reads a walk at %f steps a second as a set', (stepHz) => {
    expect(repsOf(concat(walk({ start: 0, seconds: 120, stepHz }), still({ start: 120, seconds: 20 })))).toEqual([]);
  });

  it.each([1, 2, 3, 4, 5, 6])('never reads a rest with a restless hand as a set (%i)', (seed) => {
    expect(repsOf(concat(fidget({ start: 0, seconds: 180, seed }), still({ start: 180, seconds: 20 })))).toEqual([]);
  });

  it.each([1, 2, 3, 4])('never reads putting plates on a bar as a set (%i)', (seed) => {
    expect(repsOf(concat(carry({ start: 0, trips: 6, seed }), still({ start: 120, seconds: 20 })))).toEqual([]);
  });

  it('counts only the reps when the hand fidgets right before and after', () => {
    const s = concat(fidget({ start: 0, seconds: 40, seed: 9 }), press(40, 8), fidget({ start: 64, seconds: 40, seed: 10 }), still({ start: 104, seconds: 20 }));
    expect(repsOf(s)).toEqual([8]);
  });

  it('counts through a short breath between reps', () => {
    const s = concat(still({ start: 0, seconds: 5 }), press(5, 6), still({ start: 23, seconds: 3 }), press(26, 2), still({ start: 32, seconds: 20 }));
    expect(repsOf(s)).toEqual([8]);
  });

  it('splits two sets with a real rest between them', () => {
    expect(repsOf(concat(press(0), still({ start: 15, seconds: 40 }), press(55), still({ start: 70, seconds: 20 })))).toEqual([5, 5]);
  });

  it('follows reps that slow down', () => {
    const periods = [2.5, 2.5, 2.6, 2.7, 2.8, 3, 3.2, 3.5];
    let start = 10;
    const parts: MotionSecond[][] = [still({ start: 0, seconds: 10 })];
    const grind = lift({ start, reps: 8, periodS: periods, tiltDeg: 40 });
    start += Math.ceil(periods.reduce((a, b) => a + b, 0));
    parts.push(grind, still({ start, seconds: 20 }));
    expect(repsOf(concat(...parts))).toEqual([8]);
  });

  it('gives the same answer however the band sits on the arm', () => {
    const s = concat(still({ start: 0, seconds: 10 }), press(10, 6), still({ start: 28, seconds: 20 }));
    const turned = s.map((x) => ({ ...x, accel: [x.accel[1].map((v) => -v), x.accel[0], x.accel[2].map((v) => -v)] as const }));
    expect(findSets(turned)).toEqual(findSets(s));
  });

  it('needs three reps, or fewer when told how many to expect', () => {
    const s = concat(still({ start: 0, seconds: 10 }), press(10, 2), still({ start: 16, seconds: 20 }));
    expect(repsOf(s)).toEqual([]);
    expect(findSets(s, { minReps: 2 }).sets.map((x) => x.count.reps)).toEqual([2]);
  });

  it('keeps a set open until the wrist has done something else for a while', () => {
    const r = findSets(concat(press(0), still({ start: 15, seconds: 5 })));
    expect(r.sets).toEqual([]);
    expect(r.open?.count.reps).toBe(5);
    expect(findSets(concat(press(0), still({ start: 15, seconds: 5 })), { now: 15 + AUTO_SETS.closeSilenceS + 2 }).sets).toHaveLength(1);
  });

  it('closes an open set when the wearer says it is done, and ignores what follows', () => {
    const r = findSets(concat(press(0), fidget({ start: 15, seconds: 10, seed: 3 })), { closeAt: 15 });
    expect(r.sets.map((x) => x.count.reps)).toEqual([5]);
    expect(r.open).toBeNull();
  });

  it('finds nothing where a set is known already', () => {
    const s = concat(press(0), still({ start: 15, seconds: 40 }), press(55), still({ start: 70, seconds: 20 }));
    const sets = findSets(s, { taken: [{ start: 0, end: 15 }] }).sets;
    expect(sets).toHaveLength(1);
    expect(sets[0]?.start).toBeGreaterThan(50);
  });

  it('finds nothing without motion or with a still wrist', () => {
    expect(findSets([])).toEqual({ sets: [], open: null });
    expect(repsOf(still({ start: 0, seconds: 60 }))).toEqual([]);
  });

  it('bridges a second that is missing', () => {
    const s = concat(still({ start: 0, seconds: 10 }), press(10, 8), still({ start: 34, seconds: 20 })).filter((x) => x.t !== 20);
    expect(repsOf(s)).toEqual([8]);
  });
});

describe('matchSets', () => {
  const found = (start: number, end: number, reps: number): FoundSet => ({ start, end, count: { reps, confidence: 'high', tutS: end - start, tempoS: (end - start) / reps, intensityDrop: null } });

  it('pairs sets logged late, in order', () => {
    const sets = [found(100, 120, 8), found(220, 240, 8)];
    expect(matchSets([{ doneAt: 125, reps: 8 }, { doneAt: 340, reps: 8 }], sets)).toEqual(sets);
  });

  it('pairs a set logged just before it starts', () => {
    const sets = [found(105, 125, 8)];
    expect(matchSets([{ doneAt: 100, reps: 8 }], sets)).toEqual(sets);
  });

  it('leaves a set without lifting alone', () => {
    const only = found(100, 120, 8);
    expect(matchSets([{ doneAt: 125, reps: 8 }, { doneAt: 900, reps: 8 }], [only])).toEqual([only, null]);
  });

  it('takes the set with the fitting reps when two could be meant', () => {
    const real = found(100, 124, 8);
    expect(matchSets([{ doneAt: 140, reps: 8 }], [real, found(126, 134, 3)])).toEqual([real]);
  });

  it('believes a two-rep set only where one was logged', () => {
    const two = found(100, 106, 2);
    expect(matchSets([{ doneAt: 110, reps: 2 }], [two])).toEqual([two]);
    expect(matchSets([{ doneAt: 110, reps: 10 }], [two])).toEqual([null]);
  });

  it('pairs a workout typed in afterwards one for one, only when the numbers agree', () => {
    const sets = [found(100, 120, 8), found(220, 240, 8)];
    const typed = [{ doneAt: 2_000, reps: 8 }, { doneAt: 2_010, reps: 8 }];
    expect(matchSets(typed, sets)).toEqual(sets);
    expect(matchSets([...typed, { doneAt: 2_020, reps: 8 }], sets)).toEqual([null, null, null]);
  });
});
