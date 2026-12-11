import { DEFAULT_ORIENTATION } from '@openhoop/analytics';
import type { MotionSecond } from '@openhoop/analytics';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { concat, lift, still } from '../../analytics/test/support/motionSignal';
import {
  addStrengthSessionExercise,
  addStrengthSet,
  computeSessionMotion,
  deleteStrengthSet,
  insertSignals,
  listSetMotion,
  listStrengthData,
  logSetWithAutoSets,
  nextAssignment,
  openStore,
  reanalyseStaleMotion,
  runAutoSets,
  setMotionCursor,
  startStrengthSession,
} from '../src/index';
import type { DeviceRow, ImuSecond, PlannedExercise, StrengthSession, StrengthSetInput, Store } from '../src/index';
import { openStrictDriver } from './strictDriver';

const T0 = 1_795_900_000;
const DEVICE: Omit<DeviceRow, 'id'> = { bleId: 'AA', name: 'MG', model: 'MG', firmware: '50.43.2.0', serial: null, ownerSince: null, configSnapshot: null };
const PRESS: PlannedExercise = { exerciseKey: 'press', exerciseName: 'Press', muscle: 'shoulders', sets: 3, reps: 5, weightKg: 20 };
const CURL: PlannedExercise = { exerciseKey: 'curl', exerciseName: 'Curl', muscle: 'biceps', sets: 2, reps: 8, weightKg: 10 };

const press = (start: number): MotionSecond[] => lift({ start, reps: 5, periodS: 3, tiltDeg: 40 });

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

  async function run(id: number, nowBand: number, offsetS = 0): Promise<number> {
    return runAutoSets(store.driver, deviceId, await load(id), offsetS, nowBand, DEFAULT_ORIENTATION);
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

  it('scans on from the stored cursor when handed an old copy of the session', async () => {
    await storeMotion(threePresses(T0));
    const id = await start([PRESS]);
    const old = await load(id);
    await runAutoSets(store.driver, deviceId, old, 0, T0 + 195, DEFAULT_ORIENTATION);
    await store.driver.run('DELETE FROM strength_sets');
    await store.driver.run('DELETE FROM strength_set_tombstones');
    expect(await runAutoSets(store.driver, deviceId, old, 0, T0 + 195, DEFAULT_ORIENTATION)).toBe(0);
  });

  it('reads the motion confidence back', async () => {
    await storeMotion(threePresses(T0));
    const id = await start([PRESS]);
    await run(id, T0 + 195);
    const [first] = (await load(id)).sets;
    expect((await listSetMotion(store.driver, [id])).get(first?.id ?? -1)?.confidence).toMatch(/^(high|low)$/);
  });

  it('finds quieter sets the same when polled every 3 s', async () => {
    const quiet = (t: number): MotionSecond[] => lift({ start: t, reps: 5, periodS: 4, tiltDeg: 12 });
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

  it('skips a lift with steps around it', async () => {
    await storeMotion(concat(press(T0), still({ start: T0 + 15, seconds: 30 })));
    for (let i = 0; i < 10; i++) {
      await store.driver.run("INSERT INTO samples_1hz (device_id, t, source, steps) VALUES (?, ?, 'history', ?)", [deviceId, T0 + i, 100 + i]);
    }
    const id = await start([PRESS]);
    expect(await run(id, T0 + 45)).toBe(0);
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
    expect(band.map((setId) => motion.get(setId)?.algo)).toEqual(['strength.motion@3', 'strength.motion@3', 'strength.motion@3']);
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
      return logSetWithAutoSets(store.driver, deviceId, await load(id), TAPPED, nowS, 0, DEFAULT_ORIENTATION);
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

    it('adds a manual set when no band set is near', async () => {
      const id = await start([PRESS]);
      expect(await tap(id, T0 + 300)).toBe(true);
      const { sets } = await load(id);
      expect(sets).toHaveLength(1);
      expect(sets[0]).toMatchObject({ reps: 6, source: 'manual', detected: null, doneAt: T0 + 300 });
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
