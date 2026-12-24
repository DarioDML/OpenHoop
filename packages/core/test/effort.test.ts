import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ALGO, CANDIDATE_ALGO, DEFAULT_CALIBRATION, STRESS_POST_WORKOUT_S, STRESS_WINDOW_S, loadFromSum, sigmoidLoadFromDose, sumFromLoad } from '@openhoop/analytics';
import type { Interval, Profile, Sample, StressWindow } from '@openhoop/analytics';
import { DAY_RECORD_VERSION, SLOTS, activeVersions, addStrengthSet, bindActivityStore, finishStrengthSession, openStore, recomputeDays, startStrengthSession } from '../src/index';
import type { DayRecord, DeviceRow, Store } from '../src/index';
import { effortValues } from '../src/day/effort';
import { shadowCollector } from '../src/day/shadow';
import type { DayInputs } from '../src/day/inputs';
import { blankDay, dayKeyAt, dayStartAt } from './dayFactory';
import { TZ_S, simulateDays } from './sampleFactory';
import { openStrictDriver } from './strictDriver';

const PROFILE: Profile = { maxHr: 190, birthYear: null, restingHr: 50 };
const TODAY = 40;

function inputs(overrides: Partial<DayInputs>): DayInputs {
  const start = dayStartAt(TODAY);
  return {
    key: dayKeyAt(TODAY),
    start,
    end: start + 86_400,
    tz: TZ_S,
    zones: [{ from: 0, offsetS: TZ_S }],
    year: 2026,
    running: false,
    samples: [],
    main: null,
    measured: null,
    periods: [],
    stageEpochs: [],
    wear: [],
    activities: [],
    history: [],
    existing: null,
    profile: PROFILE,
    calibration: DEFAULT_CALIBRATION,
    slots: SLOTS,
    versions: activeVersions(SLOTS, {}),
    shadow: null,
    ...overrides,
  };
}

interface Part {
  seconds: number;
  hr: number;
  spm: number;
  motion: number;
}

function day(parts: readonly Part[], start = dayStartAt(TODAY)): Sample[] {
  const out: Sample[] = [];
  let t = start;
  let steps = 0;
  for (const p of parts) {
    for (let k = 0; k < p.seconds; k++) {
      steps += p.spm / 60;
      out.push({ t, hr: p.hr, rr: [], steps: Math.floor(steps), skinTempC: null, spo2Raw: null, state: 'WAKE', motionG: p.motion });
      t++;
    }
  }
  return out;
}

const calm = (seconds: number): Part => ({ seconds, hr: 70, spm: 0, motion: 0.02 });

function touches(w: StressWindow, span: Interval): boolean {
  return w.t <= span.end + STRESS_POST_WORKOUT_S && w.t + STRESS_WINDOW_S > span.start;
}

function doseDay(index: number, dose: number | null): DayRecord {
  return blankDay(index, { loadDose: dose === null ? { value: null, reason: 'low-coverage', coverage: null, algo: ALGO.load } : { value: dose, reason: null, coverage: 1, algo: ALGO.load } });
}

describe('effort stage', () => {
  it('stores the dose beside Load and the maximum heart rate behind it', () => {
    const part = effortValues(inputs({ samples: day([calm(36_000), { seconds: 1_200, hr: 150, spm: 160, motion: 0.4 }, calm(3_600)]) }), null);
    expect(part.load.value).not.toBeNull();
    expect(part.loadDose?.value).toBeCloseTo(sumFromLoad(part.load.value ?? 0), 6);
    expect(part.loadDose?.algo).toBe(ALGO.load);
    expect(part.loadMaxHr).toEqual({ value: 190, reason: null, coverage: null, algo: ALGO.maxHr });
  });

  it('works out Load with the sigmoid curve when it is chosen, keeping the dose on the default scale', () => {
    const samples = day([calm(36_000), { seconds: 3_600, hr: 160, spm: 160, motion: 0.4 }, calm(3_600)]);
    const current = effortValues(inputs({ samples }), null);
    const versions = activeVersions(SLOTS, { load: CANDIDATE_ALGO.load });
    const sigmoid = effortValues(inputs({ samples, versions }), null);
    expect(current.load.algo).toBe(ALGO.load);
    expect(sigmoid.load.algo).toBe(CANDIDATE_ALGO.load);
    expect(sigmoid.load.value).not.toBeNull();
    expect(sigmoid.load.value).not.toBeCloseTo(current.load.value ?? 0, 3);
    expect(sigmoid.loadDose?.algo).toBe(CANDIDATE_ALGO.load);
    expect(loadFromSum(sigmoid.loadDose?.value ?? 0)).toBeCloseTo(sigmoid.load.value ?? 0, 6);
  });

  it('gives a sigmoid Load so far on a short day', () => {
    const versions = activeVersions(SLOTS, { load: CANDIDATE_ALGO.load });
    const part = effortValues(inputs({ samples: day([calm(6_000), { seconds: 1_800, hr: 170, spm: 160, motion: 0.4 }]), versions }), null);
    expect(part.load.value).toBeNull();
    expect(part.loadSoFar).not.toBeNull();
    expect(part.loadSoFar).toBeGreaterThan(0);
    expect(part.loadSoFar).toBeLessThan(sigmoidLoadFromDose(1));
  });

  it('reports both Load curves to the preview', () => {
    const shadow = shadowCollector();
    effortValues(inputs({ samples: day([calm(36_000), { seconds: 3_600, hr: 160, spm: 160, motion: 0.4 }]), shadow: shadow.sink }), null);
    const algos = (shadow.values().load ?? []).map((v) => v.algo);
    expect(algos).toEqual([ALGO.load, CANDIDATE_ALGO.load]);
    expect((shadow.values().load ?? []).every((v) => v.value !== null)).toBe(true);
  });

  it('labels the maximum heart rate with the chosen version', () => {
    const versions = activeVersions(SLOTS, { maxHr: CANDIDATE_ALGO.maxHr });
    const profile: Profile = { maxHr: null, birthYear: 1986, restingHr: 50, observedMaxHr: 188 };
    const part = effortValues(inputs({ samples: day([calm(36_000)]), versions, profile }), null);
    expect(part.loadMaxHr).toEqual({ value: 188, reason: null, coverage: null, algo: CANDIDATE_ALGO.maxHr });
  });

  it('stores the trend from the 28th day', () => {
    const samples = day([calm(36_000), { seconds: 1_200, hr: 150, spm: 160, motion: 0.4 }, calm(3_600)]);
    const short = Array.from({ length: 26 }, (_, i) => doseDay(TODAY - 26 + i, 0));
    expect(effortValues(inputs({ samples, history: short }), null).loadTrend).toEqual({ algo: ALGO.loadTrend, reason: 'needs-history', fatigue: null, fitness: null, state: null });
    const full = Array.from({ length: 27 }, (_, i) => doseDay(TODAY - 27 + i, 0));
    const trend = effortValues(inputs({ samples, history: full }), null).loadTrend;
    expect(trend).toMatchObject({ algo: ALGO.loadTrend, reason: null, state: 'building' });
    expect(trend?.fatigue).toBeGreaterThan(trend?.fitness ?? Infinity);
  });

  it('leaves a day missing from the history and a running day out of the load trend', () => {
    const samples = day([calm(36_000)]);
    const full = Array.from({ length: 30 }, (_, i) => doseDay(TODAY - 30 + i, 100));
    const gappy = full.filter((_, i) => i !== 25);
    const zeroed = full.map((d, i) => (i === 25 ? doseDay(TODAY - 30 + i, 0) : d));
    const fatigueOf = (history: DayRecord[]): number => effortValues(inputs({ samples, history, running: true }), null).loadTrend?.fatigue ?? Number.NaN;
    expect(fatigueOf(gappy)).toBeCloseTo(100, 6);
    expect(fatigueOf(zeroed)).toBeLessThan(95);
    const running = effortValues(inputs({ samples, history: full, running: true }), null).loadTrend;
    expect(running).toMatchObject({ state: 'steady' });
    expect(running?.fatigue).toBeCloseTo(100, 6);
  });

  it('stores a recovery event after a hard effort and a still stop', () => {
    const stop: Part = { seconds: 200, hr: 130, spm: 0, motion: 0.02 };
    const samples = day([calm(3_600), { seconds: 400, hr: 175, spm: 160, motion: 0.4 }, stop, calm(3_600)]);
    const recovery = effortValues(inputs({ samples }), null).hrRecovery;
    expect(recovery?.algo).toBe(ALGO.hrRecovery);
    expect(recovery?.events).toHaveLength(1);
    expect(recovery?.events[0]).toMatchObject({ stopT: dayStartAt(TODAY) + 4_000, peakHr: 175, hrr60: 45, hrr120: 45 });
  });

  it('counts movement without steps while awake, not in sleep', () => {
    const start = dayStartAt(TODAY);
    const samples = day([calm(3_600), { seconds: 3_600, hr: 85, spm: 0, motion: 0.13 }, { seconds: 3_600, hr: 85, spm: 0, motion: 0.13 }]);
    const period = { onset: start + 7_200, offset: start + 10_800, asleepS: 3_600, inBedS: 3_600, nap: true, source: 'detected' as const, editId: null };
    const moved = effortValues(inputs({ samples }), null).activeMinutes?.moveMlPerKg;
    const napped = effortValues(inputs({ samples, periods: [period] }), null).activeMinutes?.moveMlPerKg;
    expect(moved).toBeCloseTo(120 * 0.8 * 3.5, 0);
    expect(napped).toBeCloseTo(60 * 0.8 * 3.5, 0);
  });

  it('stores moving minutes, outside sleep, or nothing without motion', () => {
    const start = dayStartAt(TODAY);
    const samples = day([calm(600), { seconds: 900, hr: 90, spm: 0, motion: 0.6 }, { seconds: 600, hr: 90, spm: 80, motion: 0.1 }, calm(600)]);
    expect(effortValues(inputs({ samples }), null).moving).toEqual({ algo: ALGO.moving, minutes: 25, measuredMin: 45 });
    const asleep = { onset: start + 600, offset: start + 1_500, asleepS: 900, inBedS: 900, nap: true, source: 'detected' as const, editId: null };
    expect(effortValues(inputs({ samples, periods: [asleep] }), null).moving).toEqual({ algo: ALGO.moving, minutes: 10, measuredMin: 30 });
    expect(effortValues(inputs({ samples: samples.map((s) => ({ ...s, motionG: null })) }), null).moving).toBeNull();
  });

  it('stores cadence minutes', () => {
    const samples = day([calm(600), { seconds: 900, hr: 100, spm: 120, motion: 0.2 }, { seconds: 300, hr: 140, spm: 140, motion: 0.3 }, calm(600)]);
    expect(effortValues(inputs({ samples }), null).cadence).toEqual({ algo: ALGO.cadence, briskMin: 20, vigorousMin: 5, measuredMin: 40 });
    expect(effortValues(inputs({ samples: samples.map((s) => ({ ...s, steps: null })) }), null).cadence).toBeNull();
  });

  it('a heart-rate-only stretch is stored as a possible workout', () => {
    const samples = day([calm(3_600), { seconds: 900, hr: 160, spm: 0, motion: 0.01 }, calm(3_600)]);
    const workouts = effortValues(inputs({ samples }), null).workouts;
    expect(workouts).toEqual([expect.objectContaining({ source: 'auto', trigger: 'hr', possible: true, label: null })]);
    expect(workouts[0]).not.toHaveProperty('kind');
  });

  it('stores the kind of a detected run and walk, and leaves the free-text label alone', () => {
    const samples = day([calm(3_600), { seconds: 1_500, hr: 165, spm: 162, motion: 0.4 }, calm(3_600), { seconds: 1_500, hr: 110, spm: 115, motion: 0.2 }, calm(3_600)]);
    const workouts = effortValues(inputs({ samples }), null).workouts;
    expect(workouts.map((w) => [w.kind, w.label])).toEqual([
      ['running', null],
      ['walking', null],
    ]);
  });

  it('keeps manual workouts as they were', () => {
    const start = dayStartAt(TODAY);
    const manual = { start: start + 100, end: start + 700, zoneSeconds: [0, 0, 0, 0, 0, 0], avgHr: 120, maxHr: 130, source: 'manual' as const, label: 'run' };
    const workouts = effortValues(inputs({ samples: day([calm(3_600)]), existing: blankDay(TODAY, { workouts: [manual] }) }), null).workouts;
    expect(workouts).toEqual([manual]);
  });

  it('leaves a logged activity and the half hour after it out of stress', () => {
    const start = dayStartAt(TODAY);
    const activity: Interval = { start: start + 7_200, end: start + 9_000 };
    const samples = day([calm(36_000)]);
    const before = effortValues(inputs({ samples }), null).stress?.windows ?? [];
    const after = effortValues(inputs({ samples, activities: [activity] }), null).stress?.windows ?? [];
    expect(before.some((w) => touches(w, activity))).toBe(true);
    expect(after.some((w) => touches(w, activity))).toBe(false);
    expect(after).toEqual(before.filter((w) => !touches(w, activity)));
  });
});

describe('stored effort fields', () => {
  let store: Store;
  const DEVICE: Omit<DeviceRow, 'id'> = { bleId: 'AA', name: 'Band', model: '5.0', firmware: '1', serial: 'S', ownerSince: null, configSnapshot: null };

  beforeEach(async () => {
    store = await openStore(openStrictDriver());
  });
  afterEach(async () => {
    await store.driver.close();
  });

  it('bumps the record version for the new fields', () => {
    expect(DAY_RECORD_VERSION).toBeGreaterThanOrEqual(12);
  });

  it('older records without these fields still parse', async () => {
    const deviceId = (await store.upsertDevice(DEVICE)).id;
    const old = blankDay(3, { deviceId, workouts: [{ start: 1, end: 700, zoneSeconds: [0, 0, 0, 0, 0, 0], avgHr: 120, maxHr: 150, source: 'auto', label: null }] });
    await store.replaceDay(old);
    const [read] = await store.listDays(deviceId, '0000-01-01', '9999-12-31');
    expect(read?.loadDose).toBeUndefined();
    expect(read?.loadTrend).toBeUndefined();
    expect(read?.hrRecovery).toBeUndefined();
    expect(read?.cadence).toBeUndefined();
    expect(read?.workouts[0]?.possible).toBeUndefined();
    expect(read?.workouts[0]?.kind).toBeUndefined();
  });

  it('a stored day keeps the kind of its detected workouts', async () => {
    const deviceId = (await store.upsertDevice(DEVICE)).id;
    const run = { start: 1, end: 1_500, zoneSeconds: [0, 0, 0, 0, 0, 0], avgHr: 160, maxHr: 170, source: 'auto' as const, label: null, trigger: 'hr+cadence' as const, possible: false, kind: 'running' as const };
    await store.replaceDay(blankDay(3, { deviceId, workouts: [run] }));
    const [read] = await store.listDays(deviceId, '0000-01-01', '9999-12-31');
    expect(read?.workouts[0]?.kind).toBe('running');
  });

  it('recompute leaves logged activities out of stress, but not deleted ones', async () => {
    const deviceId = (await store.upsertDevice(DEVICE)).id;
    const rows = simulateDays(deviceId, { days: 2 });
    await store.insertSamples(rows);
    const opts = { deviceId, from: rows[0]?.t ?? 0, to: (rows[rows.length - 1]?.t ?? 0) + 1, profile: PROFILE, tzOffsetS: TZ_S };
    const windowsOf = (records: readonly DayRecord[]): StressWindow[] => records.flatMap((r) => r.stress?.windows ?? []);
    const before = windowsOf(await recomputeDays(store, opts));
    const target = before[Math.floor(before.length / 2)];
    expect(target).toBeDefined();
    const kept = before[before.length - 1];
    if (target === undefined || kept === undefined) return;
    const activity: Interval = { start: target.t + 60, end: target.t + 1_260 };
    const deleted: Interval = { start: kept.t + 60, end: kept.t + 1_260 };
    const activities = bindActivityStore(store.driver);
    const metrics = { activeS: 0, load: null, loadReason: 'no-data', zoneSeconds: [0, 0, 0, 0, 0, 0], avgHr: null, maxHr: null, hrSeconds: 0, activeMinutes: null };
    const input = { deviceId, source: 'manual' as const, detectedStart: null, type: 'strength', paused: [], note: null };
    await activities.save({ ...input, ...activity }, metrics, 1);
    const removed = await activities.save({ ...input, ...deleted }, metrics, 1);
    await activities.setDeleted(removed.id, 2, 2);
    const after = windowsOf(await recomputeDays(store, opts));
    expect(after.some((w) => touches(w, activity))).toBe(false);
    expect(after.some((w) => w.t === kept.t)).toBe(true);
  }, 60_000);

  it('recompute leaves a finished strength session out of stress', async () => {
    const deviceId = (await store.upsertDevice(DEVICE)).id;
    const rows = simulateDays(deviceId, { days: 2 });
    await store.insertSamples(rows);
    const opts = { deviceId, from: rows[0]?.t ?? 0, to: (rows[rows.length - 1]?.t ?? 0) + 1, profile: PROFILE, tzOffsetS: TZ_S };
    const windowsOf = (records: readonly DayRecord[]): StressWindow[] => records.flatMap((r) => r.stress?.windows ?? []);
    const target = windowsOf(await recomputeDays(store, opts))[0];
    expect(target).toBeDefined();
    if (target === undefined) return;
    const session: Interval = { start: target.t + 60, end: target.t + 1_260 };
    const exercise = { exerciseKey: 'lib:back_squat', exerciseName: 'Back squat', muscle: 'quads' as const };
    const id = await startStrengthSession(store.driver, { templateId: null, name: 'Legs', day: '2026-01-01', exercises: [{ ...exercise, sets: 1, reps: 5, weightKg: 100 }] }, session.start);
    await addStrengthSet(store.driver, id, { ...exercise, reps: 5, weightKg: 100, rpe: null }, session.start + 60);
    await finishStrengthSession(store.driver, id, session.end);
    const after = windowsOf(await recomputeDays(store, opts));
    expect(after.some((w) => touches(w, session))).toBe(false);
  }, 60_000);

  it('recompute stores the new fields on every day', async () => {
    const deviceId = (await store.upsertDevice(DEVICE)).id;
    const rows = simulateDays(deviceId, { days: 2 });
    await store.insertSamples(rows);
    const records = await recomputeDays(store, { deviceId, from: rows[0]?.t ?? 0, to: (rows[rows.length - 1]?.t ?? 0) + 1, profile: PROFILE, tzOffsetS: TZ_S });
    for (const r of records) {
      expect(r.loadDose?.algo).toBe(ALGO.load);
      expect(r.loadTrend).toMatchObject({ algo: ALGO.loadTrend, reason: 'needs-history' });
      expect(r.hrRecovery).toEqual({ algo: ALGO.hrRecovery, events: [] });
      expect(r.cadence?.algo).toBe(ALGO.cadence);
      expect(r.loadMaxHr?.algo).toBe(ALGO.maxHr);
    }
  }, 60_000);
});
