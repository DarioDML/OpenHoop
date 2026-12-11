import { DEFAULT_ORIENTATION, type MotionSecond } from '@openhoop/analytics';
import { insertSignals, listStrengthData, openStore, startStrengthSession, type ImuSecond, type PlannedExercise, type SqlDriver, type StrengthSession, type StrengthSetInput, type Store } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';

import { AUTO_SETS_KEY, HIGH_RATE_MOTION_KEY, detectSetsFor, logSetFor, saveAutoSets, type AutoSetsContext } from '@/data/autoSetsFlow';

import { concat, lift, still } from '../../../packages/analytics/test/support/motionSignal';

jest.mock('@noble/hashes/sha2.js', () => jest.requireActual('./support/nodeSha256'));

const T0 = 1_795_900_000;
const PRESS: PlannedExercise = { exerciseKey: 'press', exerciseName: 'Press', muscle: 'shoulders', sets: 3, reps: 5, weightKg: 20 };
const TAPPED: StrengthSetInput = { exerciseKey: 'press', exerciseName: 'Press', muscle: 'shoulders', reps: 6, weightKg: 20, rpe: null };

function toImu(deviceId: number, s: MotionSecond): ImuSecond {
  const lsb = (axis: readonly number[], scale: number): number[] => axis.map((v) => Math.round(v * scale));
  return { deviceId, t: s.t, rateHz: s.rateHz, accel: [lsb(s.accel[0], 4096), lsb(s.accel[1], 4096), lsb(s.accel[2], 4096)], gyro: [lsb(s.gyro[0], 16.384), lsb(s.gyro[1], 16.384), lsb(s.gyro[2], 16.384)] };
}

const press = (start: number): MotionSecond[] => lift({ start, reps: 5, periodS: 3, tiltDeg: 40 });

describe('automatic sets in the app', () => {
  let driver: SqlDriver;
  let store: Store;
  let deviceId: number;

  beforeEach(async () => {
    driver = openNodeDriver(':memory:');
    store = await openStore(driver);
    deviceId = (await store.upsertDevice({ bleId: 'AA', name: 'MG', model: 'MG', firmware: '50.43.2.0', serial: null, ownerSince: null, configSnapshot: null })).id;
  });
  afterEach(async () => {
    await driver.close();
  });

  const ctx = (on: boolean): AutoSetsContext => ({ on, deviceId, offsetS: 0, orientation: DEFAULT_ORIENTATION });

  async function session(): Promise<StrengthSession> {
    const id = await startStrengthSession(driver, { templateId: null, name: 'Push', day: '2026-11-28', exercises: [PRESS] }, T0);
    const found = (await listStrengthData(driver)).sessions.find((s) => s.id === id);
    if (found === undefined) throw new Error('session not stored');
    return found;
  }

  async function storeMotion(seconds: readonly MotionSecond[]): Promise<void> {
    await insertSignals(driver, { imu: seconds.map((s) => toImu(deviceId, s)), optical: [] }, null);
  }

  async function sets(): Promise<StrengthSession['sets']> {
    return (await listStrengthData(driver)).sessions.flatMap((s) => s.sets);
  }

  it('logs a plain set when automatic sets are off', async () => {
    await storeMotion(concat(press(T0), still({ start: T0 + 15, seconds: 30 })));
    const s = await session();
    expect(await detectSetsFor(driver, ctx(false), s, T0 + 45)).toBe(0);
    expect(await logSetFor(driver, ctx(false), s, s.id, TAPPED, T0 + 20)).toBe(true);
    expect((await sets()).map((x) => [x.source, x.detected])).toEqual([['manual', null]]);
  });

  it('adds the sets the band found', async () => {
    await storeMotion(concat(press(T0), still({ start: T0 + 15, seconds: 60 }), press(T0 + 75), still({ start: T0 + 90, seconds: 30 })));
    expect(await detectSetsFor(driver, ctx(true), await session(), T0 + 120)).toBe(2);
    expect((await sets()).map((x) => x.source)).toEqual(['band', 'band']);
  });

  it('turns a done tap after a band set into an edit', async () => {
    await storeMotion(concat(press(T0), still({ start: T0 + 15, seconds: 30 })));
    const s = await session();
    await detectSetsFor(driver, ctx(true), s, T0 + 45);
    const fresh = (await listStrengthData(driver)).sessions.find((x) => x.id === s.id) ?? s;
    expect(await logSetFor(driver, ctx(true), fresh, s.id, TAPPED, T0 + 25)).toBe(true);
    expect((await sets()).map((x) => [x.reps, x.source])).toEqual([[6, 'manual']]);
  });

  it('switches high-rate motion on with automatic sets', async () => {
    expect(await saveAutoSets(store, true)).toEqual({ autoSets: true, highRate: true });
    expect(await store.getSetting(AUTO_SETS_KEY)).toBe('1');
    expect(await store.getSetting(HIGH_RATE_MOTION_KEY)).toBe('1');
    expect(await saveAutoSets(store, false)).toEqual({ autoSets: false, highRate: true });
    expect(await store.getSetting(AUTO_SETS_KEY)).toBe('');
  });
});
