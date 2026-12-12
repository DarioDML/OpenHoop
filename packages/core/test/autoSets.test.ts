import { ALGO } from '@openhoop/analytics';
import type { MotionSecond } from '@openhoop/analytics';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { concat, fidget, lift, still, walk } from '../../analytics/test/support/motionSignal';
import {
  addStrengthSessionExercise,
  addStrengthSet,
  addBandSet,
  computeSessionMotion,
  deleteStrengthSet,
  finishStrengthSession,
  insertSignals,
  listSetMotion,
  listStrengthData,
  logSetWithAutoSets,
  nextAssignment,
  openStore,
  pruneSignalsBefore,
  reanalyseStaleMotion,
  runAutoSets,
  setMotionCursor,
  setStrengthSetPhase,
  startStrengthSession,
  updateStrengthSet,
} from '../src/index';
import type { DeviceRow, ImuSecond, PlannedExercise, StrengthSession, StrengthSetInput, Store, UpNext } from '../src/index';
import { openStrictDriver } from './strictDriver';

const T0 = 1_795_900_000;
const DEVICE: Omit<DeviceRow, 'id'> = { bleId: 'AA', name: 'MG', model: 'MG', firmware: '50.43.2.0', serial: null, ownerSince: null, configSnapshot: null };
const PRESS: PlannedExercise = { exerciseKey: 'press', exerciseName: 'Press', muscle: 'shoulders', sets: 3, reps: 5, weightKg: 20 };
const CURL: PlannedExercise = { exerciseKey: 'curl', exerciseName: 'Curl', muscle: 'biceps', sets: 2, reps: 8, weightKg: 10 };

const press = (start: number, reps = 5): MotionSecond[] => lift({ start, reps, periodS: 3, tiltDeg: 40 });

function threePresses(t0: number): MotionSecond[] {
  return concat(press(t0), still({ start: t0 + 15, seconds: 60 }), press(t0 + 75), still({ start: t0 + 90, seconds: 60 }), press(t0 + 150), still({ start: t0 + 165, seconds: 30 }));
}

function toImu(deviceId: number, s: MotionSecond): ImuSecond {
  const lsb = (axis: readonly number[], scale: number): number[] => axis.map((v) => Math.round(v * scale));
  return {
    deviceId,
    t: s.t,
    rateHz: s.rateHz,
    accel: [lsb(s.accel[0], 4096), lsb(s.accel[1], 4096), lsb(s.accel[2], 4096)],
    gyro: [lsb(s.gyro[0], 16.384), lsb(s.gyro[1], 16.384), lsb(s.gyro[2], 16.384)],
  };
}

describe('automatic sets', () => {
  let store: Store;
  let deviceId: number;

  beforeEach(async () => {
    store = await openStore(openStrictDriver());
    deviceId = (await store.upsertDevice(DEVICE)).id;
  });
  afterEach(async () => {
    await store.driver.close();
  });

  async function storeMotion(seconds: readonly MotionSecond[]): Promise<void> {
    await insertSignals(store.driver, { imu: seconds.map((s) => toImu(deviceId, s)), optical: [] }, null);
  }

  async function start(exercises: PlannedExercise[], startedAt = T0): Promise<number> {
    return startStrengthSession(store.driver, { templateId: null, name: 'Push', day: '2026-11-28', exercises }, startedAt);
  }

  async function load(id: number): Promise<StrengthSession> {
    const session = (await listStrengthData(store.driver)).sessions.find((s) => s.id === id);
    if (session === undefined) throw new Error('session not stored');
    return session;
  }

  async function run(id: number, nowBand: number, offsetS = 0, upNext: UpNext | null = null): Promise<number> {
    return runAutoSets(store.driver, deviceId, await load(id), { offsetS, nowBand, upNext });
  }

  it('logs three presses under the plan', async () => {
    await storeMotion(threePresses(T0));
    const id = await start([PRESS]);
    expect(await run(id, T0 + 195)).toBe(3);
    const { sets } = await load(id);
    expect(sets.map((s) => [s.exerciseKey, s.reps, s.weightKg, s.source])).toEqual([
      ['press', 5, 20, 'band'],
      ['press', 5, 20, 'band'],
      ['press', 5, 20, 'band'],
    ]);
  });

  it('stores the done time in phone time', async () => {
    await storeMotion(threePresses(T0));
    const id = await start([PRESS], T0 - 100);
    await run(id, T0 + 195, 100);
    const [first] = (await load(id)).sets;
    expect(first?.detected).not.toBeNull();
    expect(first?.doneAt).toBe(Math.round((first?.detected?.end ?? 0) - 100));
  });

  it('does not log a set twice when the scan runs again', async () => {
    await storeMotion(threePresses(T0));
    const id = await start([PRESS]);
    await run(id, T0 + 195);
    await setMotionCursor(store.driver, id, T0);
    expect(await run(id, T0 + 195)).toBe(0);
    expect((await load(id)).sets).toHaveLength(3);
  });

  it('logs nothing twice when handed an old copy of the session', async () => {
    await storeMotion(threePresses(T0));
    const id = await start([PRESS]);
    const old = await load(id);
    await runAutoSets(store.driver, deviceId, old, { offsetS: 0, nowBand: T0 + 195 });
    expect(await runAutoSets(store.driver, deviceId, old, { offsetS: 0, nowBand: T0 + 195 })).toBe(0);
  });

  it('reads the motion confidence back', async () => {
    await storeMotion(threePresses(T0));
    const id = await start([PRESS]);
    await run(id, T0 + 195);
    const [first] = (await load(id)).sets;
    expect((await listSetMotion(store.driver, [id])).get(first?.id ?? -1)?.confidence).toMatch(/^(high|low)$/);
  });

  it('finds quieter sets the same when polled every 3 s', async () => {
    const quiet = (t: number): MotionSecond[] => lift({ start: t, reps: 5, periodS: 4, tiltDeg: 24 });
    await storeMotion(concat(still({ start: T0, seconds: 20 }), quiet(T0 + 20), still({ start: T0 + 40, seconds: 60 }), quiet(T0 + 100), still({ start: T0 + 120, seconds: 30 })));
    const once = await start([PRESS]);
    expect(await run(once, T0 + 150)).toBe(2);
    const polled = await start([PRESS]);
    for (let now = T0 + 3; now <= T0 + 150; now += 3) await run(polled, now);
    expect((await load(polled)).sets.map((s) => s.reps)).toEqual((await load(once)).sets.map((s) => s.reps));
  });

  it('does not find a set again that was logged by hand before the setting was on', async () => {
    await storeMotion(threePresses(T0));
    const id = await start([PRESS]);
    await addStrengthSet(store.driver, id, { exerciseKey: 'press', exerciseName: 'Press', muscle: 'shoulders', reps: 5, weightKg: 20, rpe: null }, T0 + 20);
    expect(await run(id, T0 + 195)).toBe(2);
    expect((await load(id)).sets).toHaveLength(3);
  });

  it('keeps a deleted band set away', async () => {
    await storeMotion(threePresses(T0));
    const id = await start([PRESS]);
    await run(id, T0 + 195);
    const second = (await load(id)).sets[1];
    if (second === undefined) throw new Error('no second set');
    await deleteStrengthSet(store.driver, second.id);
    await setMotionCursor(store.driver, id, T0);
    await run(id, T0 + 195);
    expect((await load(id)).sets).toHaveLength(2);
  });

  it('follows the plan order and goes on with the last exercise', async () => {
    await storeMotion(concat(threePresses(T0), press(T0 + 195), still({ start: T0 + 210, seconds: 30 })));
    const id = await start([{ ...PRESS, sets: 1 }, CURL]);
    expect(await run(id, T0 + 240)).toBe(4);
    expect((await load(id)).sets.map((s) => [s.exerciseKey, s.weightKg, s.phase])).toEqual([
      ['press', 20, 'main'],
      ['curl', 10, 'main'],
      ['curl', 10, 'main'],
      ['curl', 10, 'main'],
    ]);
  });

  it('holds sets back while the session has no exercise', async () => {
    await storeMotion(threePresses(T0));
    const id = await start([]);
    expect(await run(id, T0 + 195)).toBe(0);
    expect((await load(id)).motionCursor).toBeNull();
    await addStrengthSessionExercise(store.driver, id, PRESS);
    expect(await run(id, T0 + 195)).toBe(3);
  });

  it('logs only the sets of a workout full of rest, walking and a busy hand', async () => {
    const workout = concat(
      fidget({ start: T0, seconds: 40, seed: 1 }),
      press(T0 + 40),
      fidget({ start: T0 + 55, seconds: 60, seed: 4 }),
      walk({ start: T0 + 115, seconds: 30 }),
      press(T0 + 145),
      still({ start: T0 + 160, seconds: 30 }),
      fidget({ start: T0 + 190, seconds: 60, seed: 3 }),
    );
    await storeMotion(workout);
    const id = await start([PRESS]);
    for (let now = T0 + 3; now <= T0 + 250; now += 3) await run(id, now);
    expect((await load(id)).sets.map((s) => s.reps)).toEqual([5, 5]);
  });

  it('finds a set the band also counted steps in', async () => {
    await storeMotion(concat(press(T0), still({ start: T0 + 15, seconds: 30 })));
    for (let i = 0; i < 10; i++) {
      await store.driver.run("INSERT INTO samples_1hz (device_id, t, source, steps) VALUES (?, ?, 'history', ?)", [deviceId, T0 + i, 100 + i]);
    }
    const id = await start([PRESS]);
    expect(await run(id, T0 + 45)).toBe(1);
  });

  it('logs a set under the exercise and weight on the screen', async () => {
    await storeMotion(concat(press(T0), still({ start: T0 + 15, seconds: 30 })));
    const id = await start([PRESS, CURL]);
    expect(await run(id, T0 + 45, 0, { exerciseKey: 'curl', weightKg: 12.5, phase: 'warmup' })).toBe(1);
    expect((await load(id)).sets.map((s) => [s.exerciseKey, s.weightKg, s.phase])).toEqual([['curl', 12.5, 'warmup']]);
  });

  it('goes on from the exercise the wearer is at, not from one they left early', async () => {
    const id = await start([PRESS, CURL]);
    await addStrengthSet(store.driver, id, { exerciseKey: 'press', exerciseName: 'Press', muscle: 'shoulders', reps: 5, weightKg: 20, rpe: null }, T0 + 10);
    await addStrengthSet(store.driver, id, { exerciseKey: 'curl', exerciseName: 'Curl', muscle: 'biceps', reps: 8, weightKg: 10, rpe: null }, T0 + 100);
    await addStrengthSet(store.driver, id, { exerciseKey: 'curl', exerciseName: 'Curl', muscle: 'biceps', reps: 8, weightKg: 10, rpe: null }, T0 + 200);
    expect(nextAssignment(await load(id))).toMatchObject({ exerciseKey: 'curl', phase: 'main' });
  });

  it('leaves band sets out of the per-set motion of manual sets', async () => {
    await storeMotion(threePresses(T0));
    const id = await start([PRESS]);
    await run(id, T0 + 195);
    await addStrengthSet(store.driver, id, { exerciseKey: 'press', exerciseName: 'Press', muscle: 'shoulders', reps: 5, weightKg: 20, rpe: null }, T0 + 190);
    const rows = await computeSessionMotion(store.driver, deviceId, await load(id), 0);
    expect(rows).toHaveLength(1);
    const band = (await load(id)).sets.filter((s) => s.source === 'band').map((s) => s.id);
    const motion = await listSetMotion(store.driver, [id]);
    expect(band.map((setId) => motion.get(setId)?.algo)).toEqual([ALGO.strengthMotion, ALGO.strengthMotion, ALGO.strengthMotion]);
  });

  it('does not redo the motion of band sets', async () => {
    await storeMotion(threePresses(T0));
    const id = await start([PRESS]);
    await run(id, T0 + 195);
    expect(await reanalyseStaleMotion(store.driver, deviceId, 0)).toBe(0);
  });

  describe('done taps', () => {
    const TAPPED: StrengthSetInput = { exerciseKey: 'press', exerciseName: 'Press', muscle: 'shoulders', reps: 6, weightKg: 22.5, rpe: 8 };

    async function tap(id: number, nowS: number): Promise<boolean> {
      return logSetWithAutoSets(store.driver, deviceId, await load(id), TAPPED, nowS, 0);
    }

    it('updates the band set a tap follows', async () => {
      await storeMotion(concat(press(T0), still({ start: T0 + 15, seconds: 30 })));
      const id = await start([PRESS]);
      await run(id, T0 + 45);
      const found = (await load(id)).sets[0];
      expect(await tap(id, Math.round((found?.detected?.end ?? 0) + 5))).toBe(true);
      const { sets } = await load(id);
      expect(sets).toHaveLength(1);
      expect(sets[0]).toMatchObject({ reps: 6, weightKg: 22.5, rpe: 8, source: 'manual', detected: found?.detected });
    });

    it('closes an open set at the tap', async () => {
      await storeMotion(press(T0));
      const id = await start([PRESS]);
      expect(await tap(id, T0 + 15)).toBe(true);
      const { sets } = await load(id);
      expect(sets).toHaveLength(1);
      expect(sets[0]).toMatchObject({ reps: 6, source: 'manual' });
      expect(sets[0]?.detected).not.toBeNull();
    });

    it('takes a tap a minute late for a set the band had not shown yet', async () => {
      await storeMotion(concat(press(T0), fidget({ start: T0 + 15, seconds: 60, seed: 3 })));
      const id = await start([PRESS]);
      expect(await tap(id, T0 + 75)).toBe(true);
      const { sets } = await load(id);
      expect(sets).toHaveLength(1);
      expect(sets[0]).toMatchObject({ reps: 6, source: 'manual' });
      expect(sets[0]?.detected).not.toBeNull();
    });

    it('adds no second set when the tap comes just before the lifting', async () => {
      await storeMotion(concat(still({ start: T0, seconds: 20 }), press(T0 + 20), still({ start: T0 + 35, seconds: 30 })));
      const id = await start([PRESS]);
      await tap(id, T0 + 16);
      expect(await run(id, T0 + 65)).toBe(0);
      expect((await load(id)).sets).toHaveLength(1);
    });

    it('does not log the rest of a set that was tapped as it began', async () => {
      await storeMotion(concat(still({ start: T0, seconds: 20 }), press(T0 + 20, 8), fidget({ start: T0 + 44, seconds: 100, seed: 3 })));
      const id = await start([PRESS]);
      await tap(id, T0 + 16);
      for (let now = T0 + 18; now <= T0 + 144; now += 3) await run(id, now);
      expect((await load(id)).sets).toHaveLength(1);
    });

    it('takes a second tap within the minute as the same set, for another exercise as a new one', async () => {
      await storeMotion(concat(press(T0), still({ start: T0 + 15, seconds: 60 })));
      const id = await start([PRESS, CURL]);
      await run(id, T0 + 45);
      await tap(id, T0 + 60);
      expect((await load(id)).sets.map((s) => [s.exerciseKey, s.reps])).toEqual([['press', 6]]);

      const other = await start([PRESS, CURL], T0 - 1);
      await run(other, T0 + 45);
      const curl: StrengthSetInput = { exerciseKey: 'curl', exerciseName: 'Curl', muscle: 'biceps', reps: 8, weightKg: 10, rpe: null };
      await logSetWithAutoSets(store.driver, deviceId, await load(other), curl, T0 + 60, 0);
      expect((await load(other)).sets.map((s) => s.exerciseKey)).toEqual(['press', 'curl']);
    });

    it('adds a manual set when no band set is near', async () => {
      const id = await start([PRESS]);
      expect(await tap(id, T0 + 300)).toBe(true);
      const { sets } = await load(id);
      expect(sets).toHaveLength(1);
      expect(sets[0]).toMatchObject({ reps: 6, source: 'manual', detected: null, doneAt: T0 + 300 });
    });
  });

  describe('after the counting changed', () => {
    const PRESSED: StrengthSetInput = { exerciseKey: 'press', exerciseName: 'Press', muscle: 'shoulders', reps: 5, weightKg: 22.5, rpe: 8 };
    const outdate = (): Promise<unknown> => store.driver.run("UPDATE strength_set_motion SET algo = 'strength.motion@3', reps_detected = 40");

    it('replaces the false sets of a finished workout and keeps what the wearer logged', async () => {
      await storeMotion(threePresses(T0));
      const id = await start([PRESS]);
      await addStrengthSet(store.driver, id, PRESSED, T0 + 20);
      await addStrengthSet(store.driver, id, PRESSED, T0 + 95);
      for (const at of [30, 45, 60, 110]) await addBandSet(store.driver, id, { ...PRESSED, reps: 40, weightKg: 20, rpe: null }, { start: T0 + at, end: T0 + at + 10 }, T0 + at + 10);
      await computeSessionMotion(store.driver, deviceId, await load(id), 0);
      await outdate();
      await finishStrengthSession(store.driver, id, T0 + 195);

      expect(await reanalyseStaleMotion(store.driver, deviceId, 0)).toBe(1);
      const { sets } = await load(id);
      expect(sets.map((s) => [s.source, s.reps, s.weightKg, s.rpe])).toEqual([
        ['manual', 5, 22.5, 8],
        ['manual', 5, 22.5, 8],
        ['band', 5, 22.5, null],
      ]);
      const motion = await listSetMotion(store.driver, [id]);
      expect(sets.map((s) => motion.get(s.id)?.repsDetected)).toEqual([5, 5, 5]);
      expect(await reanalyseStaleMotion(store.driver, deviceId, 0)).toBe(0);
    });

    it.each([-10, -3, 0, 3, 10])('reads a workout again when the band clock has moved %i s since', async (drift) => {
      await storeMotion(threePresses(T0));
      const id = await start([PRESS]);
      await addStrengthSet(store.driver, id, PRESSED, T0 + 16);
      await addBandSet(store.driver, id, { ...PRESSED, reps: 40 }, { start: T0 + 30, end: T0 + 60 }, T0 + 60);
      await addStrengthSet(store.driver, id, PRESSED, T0 + 190);
      await computeSessionMotion(store.driver, deviceId, await load(id), 0);
      await outdate();
      await finishStrengthSession(store.driver, id, T0 + 195);
      expect(await reanalyseStaleMotion(store.driver, deviceId, drift)).toBe(1);
      const { sets } = await load(id);
      expect(sets.map((s) => s.reps)).toEqual([5, 5, 5]);
      for (const set of sets.filter((s) => s.source === 'band')) expect(Math.abs(set.doneAt - (set.detected?.end ?? 0))).toBeLessThanOrEqual(1);
    });

    it('keeps the exercise of the band set it replaces, and a set type the wearer chose', async () => {
      await storeMotion(threePresses(T0));
      const id = await start([{ ...PRESS, sets: 1 }, { ...CURL, sets: 2 }]);
      await run(id, T0 + 195);
      const [first, second] = (await load(id)).sets;
      if (first === undefined || second === undefined) throw new Error('no sets');
      await updateStrengthSet(store.driver, first.id, { reps: 6 });
      await setStrengthSetPhase(store.driver, second.id, 'warmup');
      await outdate();
      await finishStrengthSession(store.driver, id, T0 + 195);
      expect(await reanalyseStaleMotion(store.driver, deviceId, 0)).toBe(1);
      expect((await load(id)).sets.map((s) => [s.exerciseKey, s.reps, s.weightKg, s.phase, s.source])).toEqual([
        ['press', 6, 20, 'main', 'manual'],
        ['curl', 5, 10, 'warmup', 'manual'],
        ['curl', 5, 10, 'main', 'band'],
      ]);
    });

    it('does not bring back a set the wearer deleted', async () => {
      await storeMotion(threePresses(T0));
      const id = await start([PRESS]);
      await run(id, T0 + 195);
      const second = (await load(id)).sets[1];
      if (second === undefined) throw new Error('no second set');
      await deleteStrengthSet(store.driver, second.id);
      await outdate();
      await finishStrengthSession(store.driver, id, T0 + 195);
      expect(await reanalyseStaleMotion(store.driver, deviceId, 0)).toBe(1);
      expect((await load(id)).sets.map((s) => [s.exerciseKey, s.weightKg, s.source])).toEqual([
        ['press', 20, 'band'],
        ['press', 20, 'band'],
      ]);
    });

    it('waits with a workout that is still going on, and leaves one whose motion is gone', async () => {
      await storeMotion(threePresses(T0));
      const id = await start([PRESS]);
      await run(id, T0 + 195);
      await outdate();
      expect(await reanalyseStaleMotion(store.driver, deviceId, 0)).toBe(0);
      await finishStrengthSession(store.driver, id, T0 + 195);
      await pruneSignalsBefore(store.driver, deviceId, T0 + 1_000);
      expect(await reanalyseStaleMotion(store.driver, deviceId, 0)).toBe(0);
      expect((await load(id)).sets).toHaveLength(3);
    });
  });

  it('suggests the weight of the last set of the same exercise', async () => {
    const id = await start([PRESS]);
    await addStrengthSet(store.driver, id, { exerciseKey: 'press', exerciseName: 'Press', muscle: 'shoulders', reps: 5, weightKg: 25, rpe: null }, T0 + 10);
    expect(nextAssignment(await load(id))).toEqual({ exerciseKey: 'press', exerciseName: 'Press', muscle: 'shoulders', weightKg: 25, phase: 'main' });
  });

  it('does not carry a warm-up weight into the main sets', async () => {
    const id = await start([{ ...PRESS, sets: 1, weightKg: 10, phase: 'warmup' }, PRESS]);
    await addStrengthSet(store.driver, id, { exerciseKey: 'press', exerciseName: 'Press', muscle: 'shoulders', reps: 8, weightKg: 10, rpe: null, phase: 'warmup' }, T0 + 10);
    expect(nextAssignment(await load(id))).toMatchObject({ weightKg: 20, phase: 'main' });
  });

  it('has nothing to assign without exercises', async () => {
    expect(nextAssignment(await load(await start([])))).toBeNull();
  });
});
