import { beforeEach, describe, expect, it } from 'vitest';
import {
  addStrengthSet,
  deleteStrengthSession,
  importBodyMeasurements,
  insertBodyMeasurement,
  insertJournalNote,
  insertLabResult,
  insertPeriod,
  openStore,
  removeRow,
  removeStrengthSessionExercise,
  restoreRow,
  startStrengthSession,
  upsertSymptom,
} from '../src/index';
import type { SqlDriver, SqlValue, UndoableTable } from '../src/index';
import { openStrictDriver } from './strictDriver';

const SET = { exerciseKey: 'lib:bench_press', exerciseName: 'Bench press', muscle: 'chest' as const, reps: 5, weightKg: 60, rpe: 8 };
const PLANNED = { exerciseKey: 'lib:bench_press', exerciseName: 'Bench press', muscle: 'chest' as const, sets: 3, reps: 5, weightKg: 60 };

describe('taking back a deletion', () => {
  let driver: SqlDriver;
  const all = (table: string): Promise<Record<string, SqlValue>[]> => driver.all(`SELECT * FROM ${table} ORDER BY id`);
  const remove = async (table: UndoableTable, id: number) => {
    const removed = await removeRow(driver, table, id, 99);
    if (removed === null) throw new Error('nothing was removed');
    return removed;
  };
  const session = (): Promise<number> => startStrengthSession(driver, { templateId: null, name: 'Push', day: '2026-11-25', exercises: [] }, 1_000);

  beforeEach(async () => {
    driver = openStrictDriver();
    await openStore(driver);
  });

  it.each<[UndoableTable, () => Promise<unknown>]>([
    ['cycle_periods', () => insertPeriod(driver, { startDay: '2026-11-10', endDay: '2026-11-14', flow: 2 }, 10)],
    ['symptom_logs', () => upsertSymptom(driver, { day: '2026-11-10', symptom: 'cramps', intensity: 3 }, 10)],
    ['journal_notes', () => insertJournalNote(driver, { day: '2026-11-10', body: 'Long walk', tags: ['walk'] }, 10)],
    ['body_measurements', () => insertBodyMeasurement(driver, { day: '2026-11-10', weightKg: 80, bodyFatPct: 20 }, 10)],
    ['lab_results', () => insertLabResult(driver, { biomarker: 'glucose', unit: 'mmol/L', value: 5, day: '2026-11-10', refLow: 4, refHigh: 6, note: 'fasted' }, 10)],
  ])('puts a row of %s back exactly as it was', async (table, insert) => {
    await insert();
    const before = await all(table);
    const removed = await remove(table, 1);
    expect(await all(table)).toEqual([]);
    expect(await restoreRow(driver, removed)).toBe(true);
    expect(await all(table)).toEqual(before);
  });

  it('says so when there is nothing to delete', async () => {
    expect(await removeRow(driver, 'cycle_periods', 4, 99)).toBeNull();
  });

  it('gives the entry a new id when its old one was taken in the meantime', async () => {
    await insertPeriod(driver, { startDay: '2026-11-10', endDay: null, flow: 2 }, 10);
    const removed = await remove('cycle_periods', 1);
    await insertPeriod(driver, { startDay: '2026-10-10', endDay: null, flow: 1 }, 11);
    expect(await restoreRow(driver, removed)).toBe(true);
    expect((await all('cycle_periods')).map((row) => [row.id, row.start_day])).toEqual([
      [1, '2026-10-10'],
      [2, '2026-11-10'],
    ]);
  });

  it.each([
    ['2026-11-14', '2026-11-16', false],
    ['2026-11-15', null, true],
  ])('does not lay a period over one entered since (%s)', async (startDay, endDay, returns) => {
    await insertPeriod(driver, { startDay: '2026-11-10', endDay: '2026-11-14', flow: 2 }, 10);
    const removed = await remove('cycle_periods', 1);
    await insertPeriod(driver, { startDay, endDay, flow: 1 }, 11);
    expect(await restoreRow(driver, removed)).toBe(returns);
    expect(await all('cycle_periods')).toHaveLength(returns ? 2 : 1);
  });

  it('leaves a symptom alone that was logged again', async () => {
    await upsertSymptom(driver, { day: '2026-11-10', symptom: 'cramps', intensity: 3 }, 10);
    const removed = await remove('symptom_logs', 1);
    await upsertSymptom(driver, { day: '2026-11-10', symptom: 'cramps', intensity: 1 }, 11);
    expect(await restoreRow(driver, removed)).toBe(false);
    expect((await all('symptom_logs')).map((row) => row.intensity)).toEqual([1]);
  });

  it('shows an imported weight again, which a deletion only hides', async () => {
    await importBodyMeasurements(driver, [{ day: '2026-11-21', weightKg: 79, bodyFatPct: null, externalId: 'hc-1', origin: 'com.scale' }], 12, { bodyFat: true });
    const before = await all('body_measurements');
    const removed = await remove('body_measurements', 1);
    expect((await all('body_measurements'))[0]?.deleted_at).toBe(99);
    expect(await restoreRow(driver, removed)).toBe(true);
    expect(await all('body_measurements')).toEqual(before);
  });

  it('brings back a set the band found, with its movement, and lets it be found again', async () => {
    const id = await session();
    const set = await addStrengthSet(driver, id, SET, 1_100);
    await driver.run("UPDATE strength_sets SET source = 'band', detected_start = 1050, detected_end = 1090 WHERE id = ?", [set?.id ?? 0]);
    await driver.run("INSERT INTO strength_set_motion (set_id, status, reps_detected, coverage, factor, algo, confidence) VALUES (?, 'readable', 5, 1, 1, 'test', 'high')", [set?.id ?? 0]);
    const sets = await all('strength_sets');
    const motion = await driver.all('SELECT * FROM strength_set_motion');
    const removed = await remove('strength_sets', set?.id ?? 0);
    expect(await driver.all('SELECT * FROM strength_set_motion')).toEqual([]);
    expect(await all('strength_set_tombstones')).toHaveLength(1);
    expect(await restoreRow(driver, removed)).toBe(true);
    expect(await all('strength_sets')).toEqual(sets);
    expect(await driver.all('SELECT * FROM strength_set_motion')).toEqual(motion);
    expect(await all('strength_set_tombstones')).toEqual([]);
  });

  it('brings the exercise back too when that was taken out after its last set', async () => {
    const id = await startStrengthSession(driver, { templateId: null, name: 'Push', day: '2026-11-25', exercises: [PLANNED] }, 1_000);
    const set = await addStrengthSet(driver, id, SET, 1_100);
    const exercises = await all('strength_session_exercises');
    const removed = await remove('strength_sets', set?.id ?? 0);
    expect(await removeStrengthSessionExercise(driver, Number(exercises[0]?.id))).toBe(true);
    expect(await restoreRow(driver, removed)).toBe(true);
    expect(await all('strength_session_exercises')).toEqual(exercises);
    expect(await all('strength_sets')).toHaveLength(1);
  });

  it('does not bring back a set in a later workout that got the same id', async () => {
    const id = await session();
    const set = await addStrengthSet(driver, id, SET, 1_100);
    const removed = await remove('strength_sets', set?.id ?? 0);
    await deleteStrengthSession(driver, id);
    expect(await startStrengthSession(driver, { templateId: null, name: 'Pull', day: '2026-11-25', exercises: [] }, 1_200)).toBe(id);
    expect(await restoreRow(driver, removed)).toBe(false);
    expect(await all('strength_sets')).toEqual([]);
  });

  it('does not bring back a set whose workout is gone', async () => {
    const id = await session();
    const set = await addStrengthSet(driver, id, SET, 1_100);
    const removed = await remove('strength_sets', set?.id ?? 0);
    await deleteStrengthSession(driver, id);
    expect(await restoreRow(driver, removed)).toBe(false);
    expect(await all('strength_sets')).toEqual([]);
  });
});
