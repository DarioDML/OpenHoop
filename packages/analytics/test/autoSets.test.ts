import { describe, expect, it } from 'vitest';
import { AUTO_SETS, countReps, findSets, motionWindows } from '../src/autoSets';
import { concat, lift, still, walk } from './support/motionSignal';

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

describe('countReps', () => {
  it.each([
    [5, 3],
    [8, 2],
    [5, 4],
    [12, 1.6],
  ])('counts %i reps at %f s each', (reps, periodS) => {
    const r = countReps(lift({ start: 0, reps, periodS, tiltDeg: 40 }), 0, reps * periodS);
    expect(r.reps).toBe(reps);
    expect(r.confidence).toBe('high');
  });

  it('counts a pull-up style set with small tilt', () => {
    expect(countReps(lift({ start: 0, reps: 5, periodS: 3, tiltDeg: 15 }), 0, 15).reps).toBe(5);
  });

  it('marks an irregular set as low confidence', () => {
    const s = concat(lift({ start: 0, reps: 2, periodS: 2, tiltDeg: 40 }), lift({ start: 4, reps: 2, periodS: 5, tiltDeg: 40 }));
    expect(countReps(s, 0, 14).confidence).toBe('low');
  });

  it('reports the time of the last rep', () => {
    expect(countReps(lift({ start: 100, reps: 5, periodS: 3, tiltDeg: 40 }), 100, 115).lastRepAt).toBeGreaterThan(111);
  });
});

describe('findSets', () => {
  const press = (start: number) => lift({ start, reps: 5, periodS: 3, tiltDeg: 40 });

  it('finds three sets separated by rest and walking', () => {
    const s = concat(
      press(0),
      still({ start: 15, seconds: 60 }),
      walk({ start: 75, seconds: 20 }),
      press(95),
      still({ start: 110, seconds: 60 }),
      press(170),
      still({ start: 185, seconds: 30 }),
    );
    const r = findSets(s, 0, 215, []);
    expect(r.sets.map((x) => x.count.reps)).toEqual([5, 5, 5]);
  });

  it('keeps a set open until 15 s of silence', () => {
    const r = findSets(concat(press(0), still({ start: 15, seconds: 10 })), 0, 25, []);
    expect(r.sets).toEqual([]);
    expect(r.cursor).toBeLessThanOrEqual(1);
  });

  it('bridges a 10 s gap and closes at a 20 s gap', () => {
    const bridged = findSets(
      concat(lift({ start: 0, reps: 3, periodS: 3, tiltDeg: 40 }), lift({ start: 19, reps: 3, periodS: 3, tiltDeg: 40 }), still({ start: 28, seconds: 20 })),
      0,
      48,
      [],
    );
    expect(bridged.sets.map((x) => x.count.reps)).toEqual([6]);
    const split = findSets(concat(press(0), press(35), still({ start: 50, seconds: 20 })), 0, 70, []);
    expect(split.sets).toHaveLength(2);
  });

  it('drops a short or two-rep effort', () => {
    expect(findSets(concat(lift({ start: 0, reps: 2, periodS: 1.5, tiltDeg: 40 }), still({ start: 3, seconds: 20 })), 0, 23, []).sets).toEqual([]);
  });

  it('gives the same sets when scanned in two halves', () => {
    const s = concat(press(0), still({ start: 15, seconds: 30 }), press(45), still({ start: 60, seconds: 30 }));
    const first = findSets(s, 0, 52, []);
    const second = findSets(s, first.cursor, 90, []);
    expect([...first.sets, ...second.sets].map((x) => Math.round(x.start))).toEqual(findSets(s, 0, 90, []).sets.map((x) => Math.round(x.start)));
  });

  it('trims the end to the last rep plus 0.5 s', () => {
    const [set] = findSets(concat(press(0), still({ start: 15, seconds: 20 })), 0, 35, []).sets;
    expect(set?.end).toBeCloseTo((set?.count.lastRepAt ?? 0) + 0.5, 1);
  });

  it('closes a set that runs past two minutes', () => {
    const r = findSets(lift({ start: 0, reps: 50, periodS: 3, tiltDeg: 40 }), 0, 150, []);
    expect(r.sets.length).toBeGreaterThan(0);
    for (const set of r.sets) expect(set.end - set.start).toBeLessThanOrEqual(AUTO_SETS.maxSetS + AUTO_SETS.endTrimS);
    expect(r.cursor).toBeGreaterThan(100);
  });

  it('closes an open set at closeAt', () => {
    expect(findSets(press(0), 0, 15, [], 15).sets).toHaveLength(1);
  });
});
