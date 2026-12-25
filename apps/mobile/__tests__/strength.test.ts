import type { StrengthSession, StrengthSet } from '@openhoop/core';
import { itemAt } from '@openhoop/protocol/guards';

import {
  LIBRARY,
  activeSession,
  cleanName,
  compressPlan,
  epleyOneRepMax,
  exerciseHistory,
  exerciseLabel,
  exerciseRefs,
  exerciseVolumes,
  expandPlan,
  formatClockTimer,
  groupExercises,
  heartRateStats,
  isWorkingSet,
  isWristQuiet,
  libraryIdOf,
  lowerConfidenceOneRm,
  muscleLoad,
  newRecords,
  oneRepMaxSet,
  repsLeft,
  setEffort,
  phaseChangeVolumeKg,
  planSummary,
  restRemainingS,
  selectsWrist,
  sensorOrientationFor,
  sessionRpeLoad,
  sessionTotals,
  sessionsThisWeek,
  setMarks,
  setVolumeKg,
  suggestReps,
  strengthWeek,
  suggestPlannedSet,
  suggestSet,
  validateSetDraft,
  validateTargetDraft,
  weeklyStats,
  workingSets,
} from '@/data/strength';

let nextSetId = 1;

function set(overrides: Partial<StrengthSet> & Pick<StrengthSet, 'exerciseKey' | 'reps' | 'weightKg'>): StrengthSet {
  return {
    id: nextSetId++,
    sessionId: 1,
    exerciseName: overrides.exerciseKey,
    muscle: 'chest',
    rpe: null,
    doneAt: 0,
    source: 'manual',
    detected: null,
    ...overrides,
  };
}

function session(id: number, day: string, sets: StrengthSet[], endedAt: number | null = id * 100 + 60): StrengthSession {
  return { id, templateId: null, name: `S${id}`, day, startedAt: id * 100, endedAt, sessionRpe: null, motionCursor: null, tombstones: [], exercises: [], sets: sets.map((entry) => ({ ...entry, sessionId: id })) };
}

describe('library', () => {
  it('has unique ids and plain keys', () => {
    const ids = LIBRARY.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(libraryIdOf('lib:bench_press')).toBe('bench_press');
    expect(libraryIdOf('lib:nope')).toBeNull();
    expect(libraryIdOf('custom:1')).toBeNull();
  });

  it('merges built-in and custom exercises and labels by key', () => {
    const refs = exerciseRefs([{ id: 3, name: 'Sled push', muscle: 'quads', createdAt: 1 }], (id) => `T:${id}`);
    expect(refs[0]).toEqual({ key: 'lib:bench_press', name: 'T:bench_press', muscle: 'chest', custom: false });
    expect(refs[refs.length - 1]).toEqual({ key: 'custom:3', name: 'Sled push', muscle: 'quads', custom: true });
    expect(exerciseLabel('lib:deadlift', 'Old name', (id) => `T:${id}`)).toBe('T:deadlift');
    expect(exerciseLabel('custom:3', 'Sled push', (id) => `T:${id}`)).toBe('Sled push');
  });
});

describe('validation', () => {
  it('accepts valid sets and returns numbers', () => {
    expect(validateSetDraft({ reps: '8', weight: '62,5', rpe: '' })).toEqual({ ok: true, value: { reps: 8, weightKg: 62.5, rpe: null } });
    expect(validateSetDraft({ reps: '100', weight: '0', rpe: '8.5' })).toEqual({ ok: true, value: { reps: 100, weightKg: 0, rpe: 8.5 } });
  });

  it('rejects every out-of-range or malformed number', () => {
    expect(validateSetDraft({ reps: '0', weight: '10', rpe: '' })).toEqual({ ok: false, invalid: ['reps'] });
    expect(validateSetDraft({ reps: '101', weight: '10', rpe: '' })).toEqual({ ok: false, invalid: ['reps'] });
    expect(validateSetDraft({ reps: '5.5', weight: '10', rpe: '' })).toEqual({ ok: false, invalid: ['reps'] });
    expect(validateSetDraft({ reps: '', weight: '', rpe: '' })).toEqual({ ok: false, invalid: ['reps', 'weight'] });
    expect(validateSetDraft({ reps: '5', weight: '1001', rpe: '' })).toEqual({ ok: false, invalid: ['weight'] });
    expect(validateSetDraft({ reps: '5', weight: '-5', rpe: '' })).toEqual({ ok: false, invalid: ['weight'] });
    expect(validateSetDraft({ reps: '5', weight: '1e3', rpe: '' })).toEqual({ ok: false, invalid: ['weight'] });
    expect(validateSetDraft({ reps: '5', weight: '10.123', rpe: '' })).toEqual({ ok: false, invalid: ['weight'] });
    expect(validateSetDraft({ reps: '5', weight: '10', rpe: '11' })).toEqual({ ok: false, invalid: ['rpe'] });
    expect(validateSetDraft({ reps: '5', weight: '10', rpe: '0.5' })).toEqual({ ok: false, invalid: ['rpe'] });
    expect(validateSetDraft({ reps: '5', weight: '10', rpe: '8.3' })).toEqual({ ok: false, invalid: ['rpe'] });
    expect(validateSetDraft({ reps: '5', weight: '10', rpe: 'abc' })).toEqual({ ok: false, invalid: ['rpe'] });
  });

  it('validates template targets', () => {
    expect(validateTargetDraft({ sets: '3', reps: '10', weight: '0' })).toEqual({ ok: true, value: { sets: 3, reps: 10, weightKg: 0 } });
    expect(validateTargetDraft({ sets: '0', reps: '10', weight: '0' })).toEqual({ ok: false, invalid: ['sets'] });
    expect(validateTargetDraft({ sets: '21', reps: '0', weight: 'x' })).toEqual({ ok: false, invalid: ['sets', 'reps', 'weight'] });
  });

  it('cleans names and rejects empty, long or control-character names', () => {
    expect(cleanName('  Cable   row ', { min: 1, max: 40 })).toBe('Cable row');
    expect(cleanName('   ', { min: 1, max: 40 })).toBeNull();
    expect(cleanName('x'.repeat(41), { min: 1, max: 40 })).toBeNull();
    expect(cleanName('bad\u0007name', { min: 1, max: 40 })).toBeNull();
  });
});

describe('volume', () => {
  it('multiplies reps by weight', () => {
    expect(setVolumeKg({ reps: 5, weightKg: 100 })).toBe(500);
    expect(setVolumeKg({ reps: 12, weightKg: 0 })).toBe(0);
  });

  it('adds up sets, reps and volume and groups per exercise in logging order', () => {
    const sets = [
      set({ exerciseKey: 'lib:bench_press', reps: 8, weightKg: 60 }),
      set({ exerciseKey: 'lib:back_squat', muscle: 'quads', reps: 5, weightKg: 100 }),
      set({ exerciseKey: 'lib:bench_press', reps: 6, weightKg: 65 }),
    ];
    expect(sessionTotals(sets)).toEqual({ sets: 3, reps: 19, volumeKg: 480 + 500 + 390 });
    const volumes = exerciseVolumes(sets);
    expect(volumes.map((row) => [row.exerciseKey, row.sets, row.reps, row.volumeKg])).toEqual([
      ['lib:bench_press', 2, 14, 870],
      ['lib:back_squat', 1, 5, 500],
    ]);
    expect(volumes[0]?.topSet).toMatchObject({ reps: 6, weightKg: 65 });
  });

  it('returns zero totals for no sets', () => {
    expect(sessionTotals([])).toEqual({ sets: 0, reps: 0, volumeKg: 0 });
    expect(exerciseVolumes([])).toEqual([]);
  });
});

describe('estimated 1RM (Epley 1985)', () => {
  it('uses weight × (1 + reps / 30)', () => {
    expect(epleyOneRepMax(100, 1)).toBe(100);
    expect(epleyOneRepMax(100, 5)).toBeCloseTo(116.667, 3);
    expect(epleyOneRepMax(80, 10)).toBeCloseTo(106.667, 3);
    expect(epleyOneRepMax(100, 10)).toBeCloseTo(133.333, 3);
  });

  it('gives no estimate for bodyweight, over 10 reps or invalid input', () => {
    expect(epleyOneRepMax(0, 5)).toBeNull();
    expect(epleyOneRepMax(100, 11)).toBeNull();
    expect(epleyOneRepMax(100, 0)).toBeNull();
    expect(epleyOneRepMax(100, 2.5)).toBeNull();
    expect(epleyOneRepMax(Number.NaN, 5)).toBeNull();
  });
});

describe('reps left from the RPE of a set', () => {
  it('reads RPE 10 as none, 8 as two and says nothing below 7', () => {
    expect([10, 9.5, 9, 8, 7, 6.5, null].map(repsLeft)).toEqual([0, 0.5, 1, 2, 3, null, null]);
  });

  it('adds the reps left to the ones done, up to ten in all', () => {
    expect(setEffort({ weightKg: 100, reps: 5, rpe: 8 })).toEqual({ kind: 'left', repsLeft: 2, kg: 100 * (1 + 7 / 30) });
    expect(setEffort({ weightKg: 100, reps: 5, rpe: 10 })).toEqual({ kind: 'failure' });
    expect(setEffort({ weightKg: 100, reps: 5, rpe: null })).toEqual({ kind: 'unknown' });
    expect(setEffort({ weightKg: 100, reps: 9, rpe: 8 })).toEqual({ kind: 'too-many' });
    expect(setEffort({ weightKg: 100, reps: 5, rpe: 5 })).toEqual({ kind: 'too-many' });
  });
});

describe('1RM from the heaviest low-rep set', () => {
  const bench = 'lib:bench_press';

  it('estimates from the heaviest set of 1 to 10 reps, not the highest extrapolation', () => {
    const sets = [set({ exerciseKey: bench, reps: 3, weightKg: 100 }), set({ exerciseKey: bench, reps: 10, weightKg: 90 })];
    expect(oneRepMaxSet(sets)).toMatchObject({ reps: 3, weightKg: 100 });
    const history = exerciseHistory([session(1, '2026-11-02', sets)], bench);
    expect(history.bestOneRepMax?.kg).toBeCloseTo(110, 5);
  });

  it('gives a tie in weight to the set with fewer reps', () => {
    const sets = [set({ exerciseKey: bench, reps: 5, weightKg: 100 }), set({ exerciseKey: bench, reps: 3, weightKg: 100 })];
    expect(oneRepMaxSet(sets)).toMatchObject({ reps: 3 });
    expect(exerciseHistory([session(1, '2026-11-02', sets)], bench).bestOneRepMax?.kg).toBeCloseTo(110, 5);
  });

  it('gives no estimate above 10 reps', () => {
    const sets = [set({ exerciseKey: bench, reps: 12, weightKg: 60 }), set({ exerciseKey: bench, reps: 15, weightKg: 50 })];
    expect(oneRepMaxSet(sets)).toBeNull();
    expect(oneRepMaxSet([set({ exerciseKey: bench, reps: 8, weightKg: 0 })])).toBeNull();
    const history = exerciseHistory([session(1, '2026-11-02', sets)], bench);
    expect(history.bestOneRepMax).toBeNull();
    expect(history.entries[0]?.topSet?.oneRepMaxKg).toBeNull();
  });

  it('marks a deadlift estimate as less certain', () => {
    expect(lowerConfidenceOneRm('lib:deadlift')).toBe(true);
    expect(lowerConfidenceOneRm('lib:romanian_deadlift')).toBe(true);
    expect(lowerConfidenceOneRm('lib:bench_press')).toBe(false);
  });
});

describe('muscular load', () => {
  const sets = [
    set({ exerciseKey: 'lib:bench_press', muscle: 'chest', reps: 10, weightKg: 50 }),
    set({ exerciseKey: 'lib:bench_press', muscle: 'chest', reps: 10, weightKg: 50 }),
    set({ exerciseKey: 'lib:back_squat', muscle: 'quads', reps: 5, weightKg: 100 }),
    set({ exerciseKey: 'lib:push_up', muscle: 'chest', reps: 20, weightKg: 0 }),
    set({ exerciseKey: 'lib:crunch', muscle: 'core', reps: 15, weightKg: 0 }),
  ];

  it('sums reps × weight and counts sets per primary muscle, biggest first', () => {
    const load = muscleLoad(sets);
    expect(load.map((row) => [row.muscle, row.sets, row.volumeKg])).toEqual([
      ['chest', 3, 1000],
      ['quads', 1, 500],
      ['core', 1, 0],
    ]);
    expect(load[0]?.share).toBeCloseTo(1000 / 1500, 6);
    expect(load[1]?.share).toBeCloseTo(500 / 1500, 6);
    expect(load[2]?.share).toBe(0);
  });

  it('has no share when nothing carries weight, and is empty without sets', () => {
    expect(muscleLoad([set({ exerciseKey: 'lib:crunch', muscle: 'core', reps: 15, weightKg: 0 })])[0]?.share).toBeNull();
    expect(muscleLoad([])).toEqual([]);
  });
});

describe('set phases', () => {
  const warmup = set({ exerciseKey: 'lib:back_squat', muscle: 'quads', reps: 8, weightKg: 40, phase: 'warmup' });
  const working = set({ exerciseKey: 'lib:back_squat', muscle: 'quads', reps: 5, weightKg: 100, phase: 'main' });
  const legacy = set({ exerciseKey: 'lib:back_squat', muscle: 'quads', reps: 5, weightKg: 100 });
  const drop = set({ exerciseKey: 'lib:back_squat', muscle: 'quads', reps: 8, weightKg: 70, phase: 'dropset' });

  it('treats sets without a phase as working sets and leaves warm-ups out', () => {
    expect(isWorkingSet(legacy)).toBe(true);
    expect(isWorkingSet(warmup)).toBe(false);
    expect(workingSets([warmup, working, legacy, drop])).toEqual([working, legacy, drop]);
  });

  it('leaves warm-ups out of the totals and the muscular load', () => {
    expect(sessionTotals([warmup, working])).toEqual({ sets: 1, reps: 5, volumeKg: 500 });
    expect(muscleLoad([warmup, working]).map((row) => [row.muscle, row.sets, row.volumeKg])).toEqual([['quads', 1, 500]]);
  });

  it('keeps warm-ups out of the top set, 1RM, set count and records', () => {
    const history = exerciseHistory([session(1, '2026-11-20', [warmup]), session(2, '2026-11-21', [{ ...warmup, id: nextSetId++ }, working])], 'lib:back_squat');
    expect(history.entries.map((entry) => [entry.sets.length, entry.oneRepMaxKg === null, entry.topSet === null])).toEqual([
      [2, false, false],
      [1, true, true],
    ]);
    expect(history.totalSets).toBe(1);
    expect(history.heaviest?.weightKg).toBe(100);
  });

  it('counts only the volume a type change adds or takes away', () => {
    expect(phaseChangeVolumeKg(working, 'warmup')).toBe(-500);
    expect(phaseChangeVolumeKg(warmup, 'main')).toBe(320);
    expect(phaseChangeVolumeKg(legacy, 'dropset')).toBe(0);
    expect(phaseChangeVolumeKg(warmup, 'warmup')).toBe(0);
  });
});

describe('per-set plans', () => {
  const ref = { exerciseKey: 'lib:bench_press', exerciseName: 'Bench press', muscle: 'chest' as const };
  const plan = [
    { ...ref, sets: 1, reps: 10, weightKg: 40, phase: 'warmup' as const },
    { ...ref, sets: 1, reps: 5, weightKg: 50, phase: 'warmup' as const },
    { ...ref, sets: 3, reps: 8, weightKg: 70 },
    { ...ref, sets: 1, reps: 12, weightKg: 50, phase: 'dropset' as const },
  ];

  it('expands planned blocks into single sets and packs them back', () => {
    const sets = expandPlan(plan);
    expect(sets.map((one) => one.phase)).toEqual(['warmup', 'warmup', 'main', 'main', 'main', 'dropset']);
    expect(compressPlan(ref, sets)).toEqual(plan);
  });

  it('merges neighbouring equal sets but keeps a block within the set limit', () => {
    const single = { phase: 'main' as const, reps: 5, weightKg: 100 };
    expect(compressPlan(ref, [single, single])).toEqual([{ ...ref, sets: 2, reps: 5, weightKg: 100 }]);
    expect(compressPlan(ref, Array.from({ length: 21 }, () => single)).map((item) => item.sets)).toEqual([20, 1]);
    expect(compressPlan(ref, [])).toEqual([]);
  });

  it('groups items by exercise in the order each first appears', () => {
    const groups = groupExercises([{ exerciseKey: 'a' }, { exerciseKey: 'b' }, { exerciseKey: 'a' }]);
    expect(groups.map((group) => [group.exerciseKey, group.items.length])).toEqual([
      ['a', 2],
      ['b', 1],
    ]);
  });

  it('numbers sets within their type', () => {
    expect(setMarks(['warmup', 'warmup', 'main', 'main', 'dropset', 'main']).map((mark) => `${mark.phase}${mark.n}`)).toEqual([
      'warmup1',
      'warmup2',
      'main1',
      'main2',
      'dropset1',
      'main3',
    ]);
  });

  it('summarises a plan with counts and one working target only when the working sets agree', () => {
    expect(planSummary(expandPlan(plan))).toEqual({ counts: { warmup: 2, main: 3, dropset: 1, cooldown: 0 }, working: null });
    expect(planSummary(expandPlan(plan.slice(0, 3)))).toEqual({ counts: { warmup: 2, main: 3, dropset: 0, cooldown: 0 }, working: { phase: 'main', reps: 8, weightKg: 70 } });
    expect(planSummary([]).working).toBeNull();
  });

  it('suggests the next planned set, carrying logged values only while the plan repeats', () => {
    const exercise = { exerciseKey: ref.exerciseKey, reps: 8, weightKg: 70 };
    const sets = expandPlan(plan);
    const logged = (reps: number, weightKg: number, phase: 'warmup' | 'main') => set({ exerciseKey: ref.exerciseKey, muscle: 'chest', reps, weightKg, phase });
    expect(suggestPlannedSet(exercise, sets, [])).toEqual({ reps: '10', weight: '40', rpe: '', phase: 'warmup', storedKg: 40 });
    expect(suggestPlannedSet(exercise, sets, [logged(10, 40, 'warmup')])).toEqual({ reps: '5', weight: '50', rpe: '', phase: 'warmup', storedKg: 50 });
    const three = [logged(10, 40, 'warmup'), logged(5, 50, 'warmup'), logged(8, 72.5, 'main')];
    expect(suggestPlannedSet(exercise, sets, three)).toEqual({ reps: '8', weight: '72.5', rpe: '', phase: 'main', storedKg: 72.5 });
    const five = [...three, logged(8, 72.5, 'main'), logged(8, 72.5, 'main')];
    expect(suggestPlannedSet(exercise, sets, five)).toEqual({ reps: '12', weight: '50', rpe: '', phase: 'dropset', storedKg: 50 });
    expect(suggestPlannedSet(exercise, [], [])).toEqual({ reps: '8', weight: '70', rpe: '', phase: 'main', storedKg: 70 });
  });
});

describe('wrist-quiet exercises and strap orientation', () => {
  it('marks exercises where the wrist barely moves', () => {
    for (const id of ['leg_press', 'leg_extension', 'leg_curl', 'standing_calf_raise', 'seated_calf_raise', 'hip_abduction', 'plank']) {
      expect(isWristQuiet(`lib:${id}`)).toBe(true);
    }
    expect(isWristQuiet('lib:bench_press')).toBe(false);
    expect(isWristQuiet('custom:1')).toBe(false);
  });

  it('maps the wear location to a strap placement and selects the wrist only on the wrist', () => {
    expect(sensorOrientationFor(null, 'left')).toEqual({ wrist: 'left', face: 'top', placement: 'wrist' });
    expect(sensorOrientationFor('bicep', 'right')).toEqual({ wrist: 'right', face: 'top', placement: 'bicep' });
    expect(sensorOrientationFor('waist', 'left').placement).toBe('torso');
    expect(sensorOrientationFor('calf', 'left').placement).toBe('leg');
    expect(selectsWrist(sensorOrientationFor('wrist', 'right'))).toBe(true);
    expect(selectsWrist(sensorOrientationFor('bicep', 'right'))).toBe(false);
  });
});

describe('muscular load with motion', () => {
  const bench = set({ id: 1, exerciseKey: 'lib:bench_press', muscle: 'chest', reps: 10, weightKg: 100 });
  const press = set({ id: 2, exerciseKey: 'lib:overhead_press', muscle: 'shoulders', reps: 10, weightKg: 40 });

  it('is plain volume per muscle and counts the sets with readable motion', () => {
    const load = muscleLoad([bench, press], new Set([1]));
    expect(load.map((row) => [row.muscle, row.volumeKg, row.motionSets])).toEqual([
      ['chest', 1000, 1],
      ['shoulders', 400, 0],
    ]);
    expect(muscleLoad([bench, press]).map((row) => row.motionSets)).toEqual([0, 0]);
  });
});

describe('session load from the session rating', () => {
  const rated = (rpe: number | null, endedAt: number | null, minutes = 52): StrengthSession => ({
    ...session(1, '2026-11-02', [], endedAt === null ? null : 100 + minutes * 60),
    sessionRpe: rpe,
  });

  it('is rating times minutes', () => {
    expect(sessionRpeLoad(rated(6, 1))).toEqual({ load: 312, rpe: 6, minutes: 52 });
    expect(sessionRpeLoad(rated(0, 1))).toEqual({ load: 0, rpe: 0, minutes: 52 });
    expect(sessionRpeLoad(rated(10, 1, 1))).toEqual({ load: 10, rpe: 10, minutes: 1 });
  });

  it('has no load without a rating, an end or above 6 hours', () => {
    expect(sessionRpeLoad(rated(null, 1))).toBeNull();
    expect(sessionRpeLoad(rated(6, null))).toBeNull();
    expect(sessionRpeLoad(rated(6, 1, 360))?.load).toBe(2160);
    expect(sessionRpeLoad(rated(6, 1, 361))).toBeNull();
  });
});

describe('rep suggestion from the band', () => {
  it('suggests the counted reps only when they differ from the draft', () => {
    expect(suggestReps(7, '8')).toBe(7);
    expect(suggestReps(7, '7')).toBeNull();
    expect(suggestReps(null, '8')).toBeNull();
    expect(suggestReps(0, '8')).toBeNull();
    expect(suggestReps(7, '')).toBe(7);
  });
});

describe('history and records', () => {
  const sessions = [
    session(1, '2026-11-02', [set({ exerciseKey: 'lib:bench_press', reps: 5, weightKg: 80 })]),
    session(2, '2026-11-09', [set({ exerciseKey: 'lib:bench_press', reps: 5, weightKg: 85 }), set({ exerciseKey: 'lib:bench_press', reps: 3, weightKg: 90 })]),
    session(3, '2026-11-16', [set({ exerciseKey: 'lib:bench_press', reps: 5, weightKg: 80 })]),
    session(4, '2026-11-23', [set({ exerciseKey: 'lib:bench_press', reps: 5, weightKg: 100 })], null),
  ];

  it('lists finished sessions newest first with the best estimate and heaviest set', () => {
    const history = exerciseHistory(sessions, 'lib:bench_press');
    expect(history.entries.map((entry) => entry.day)).toEqual(['2026-11-16', '2026-11-09', '2026-11-02']);
    expect(history.totalSets).toBe(4);
    expect(history.bestOneRepMax?.day).toBe('2026-11-09');
    expect(history.bestOneRepMax?.kg).toBeCloseTo(99, 4);
    expect(history.heaviest).toEqual({ weightKg: 90, reps: 3, day: '2026-11-09' });
    expect(exerciseHistory(sessions, 'lib:squat').entries).toEqual([]);
  });

  it('flags a new best estimate only against earlier finished sessions', () => {
    expect(newRecords(itemAt(sessions, 0), sessions)).toEqual([]);
    expect(newRecords(itemAt(sessions, 1), sessions)).toEqual(['lib:bench_press']);
    expect(newRecords(itemAt(sessions, 2), sessions)).toEqual([]);
  });

  it('finds the open session', () => {
    expect(activeSession(sessions)?.id).toBe(4);
    expect(activeSession(sessions.slice(0, 3))).toBeNull();
  });
});

describe('weekly trends', () => {
  const sessions = [
    session(1, '2026-11-02', [set({ exerciseKey: 'a', muscle: 'chest', reps: 10, weightKg: 50 })]),
    session(2, '2026-11-04', [set({ exerciseKey: 'b', muscle: 'quads', reps: 5, weightKg: 100 })]),
    session(3, '2026-11-24', [set({ exerciseKey: 'a', muscle: 'chest', reps: 10, weightKg: 60 })]),
    session(4, '2026-11-25', [set({ exerciseKey: 'a', muscle: 'chest', reps: 10, weightKg: 70 })], null),
  ];

  it('buckets finished sessions into Monday-first weeks ending this week', () => {
    const stats = weeklyStats(sessions, '2026-11-25', 4);
    expect(stats.map((week) => week.weekStart)).toEqual(['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23']);
    expect(stats.map((week) => week.sessions)).toEqual([2, 0, 0, 1]);
    expect(stats[0]?.volumeKg).toBe(1000);
    expect(stats[0]?.byMuscle.map((row) => row.muscle).sort()).toEqual(['chest', 'quads']);
    expect(stats[3]?.volumeKg).toBe(600);
  });

  it('counts sessions this week and marks the days', () => {
    expect(sessionsThisWeek(sessions, '2026-11-25')).toBe(1);
    expect(sessionsThisWeek(sessions, '2026-11-02')).toBe(2);
    expect(strengthWeek(sessions, '2026-11-25')).toEqual({ dots: [false, true, false, false, false, false, false], count: 1 });
    expect(strengthWeek([], '2026-11-25')).toEqual({ dots: [false, false, false, false, false, false, false], count: 0 });
  });
});

describe('heart rate and timers', () => {
  it('summarises samples and returns null without any', () => {
    expect(heartRateStats([])).toBeNull();
    expect(heartRateStats([{ t: 1, hr: 0 }])).toBeNull();
    expect(heartRateStats([{ t: 1, hr: 100 }, { t: 2, hr: 140 }, { t: 3, hr: 120 }])).toEqual({ avg: 120, max: 140, min: 100, samples: 3 });
  });

  it('computes the rest countdown from wall-clock time', () => {
    expect(restRemainingS(1_000, 90, 1_000)).toBe(90);
    expect(restRemainingS(1_000, 90, 31_500)).toBe(60);
    expect(restRemainingS(1_000, 90, 200_000)).toBe(0);
  });

  it('formats timers', () => {
    expect(formatClockTimer(0)).toBe('0:00');
    expect(formatClockTimer(75)).toBe('1:15');
    expect(formatClockTimer(3_725)).toBe('1:02:05');
    expect(formatClockTimer(-4)).toBe('0:00');
  });
});

describe('suggestSet', () => {
  it('starts from the plan and then follows the last logged set', () => {
    const exercise = { exerciseKey: 'lib:bench_press', reps: 8, weightKg: 60 };
    expect(suggestSet(exercise, [])).toEqual({ reps: '8', weight: '60', rpe: '' });
    expect(suggestSet(exercise, [set({ exerciseKey: 'lib:bench_press', reps: 6, weightKg: 62.5 })])).toEqual({ reps: '6', weight: '62.5', rpe: '' });
  });
});
