import { deleteBodyMeasurement } from './bodyMeasurements';
import { deletePeriod, deleteSymptom } from './cycle';
import { deleteJournalNote } from './journalNotes';
import { deleteLabResult } from './labResults';
import type { SqlDriver, SqlValue } from './store/types';
import { deleteStrengthSet } from './strength';

type Row = Record<string, SqlValue>;

export type UndoableTable = 'body_measurements' | 'cycle_periods' | 'symptom_logs' | 'journal_notes' | 'lab_results' | 'strength_sets';

/** A row as it was stored, kept so a deletion can be taken back. */
export interface RemovedRow {
  table: UndoableTable;
  row: Row;
  /** What a strength set hangs on: its workout, its place in the plan and what the band's movement said about it. */
  set: { workoutStart: SqlValue; exercise: Row | null; motion: Row | null } | null;
}

const DELETE: Readonly<Record<UndoableTable, (tx: SqlDriver, id: number, nowS: number) => Promise<boolean>>> = {
  body_measurements: deleteBodyMeasurement,
  cycle_periods: deletePeriod,
  symptom_logs: deleteSymptom,
  journal_notes: deleteJournalNote,
  lab_results: deleteLabResult,
  strength_sets: deleteStrengthSet,
};

async function first(tx: SqlDriver, sql: string, params: SqlValue[]): Promise<Row | null> {
  const rows = await tx.all<Row>(sql, params);
  return rows[0] ?? null;
}

const EXERCISE_OF_SET = 'SELECT * FROM strength_session_exercises WHERE session_id = ? AND exercise_key = ? ORDER BY position LIMIT 1';

function rowById(tx: SqlDriver, table: UndoableTable | 'strength_sessions' | 'strength_session_exercises', id: SqlValue): Promise<Row | null> {
  return first(tx, `SELECT * FROM ${table} WHERE id = ?`, [id]);
}

async function surroundings(tx: SqlDriver, set: Row): Promise<RemovedRow['set']> {
  const workout = await rowById(tx, 'strength_sessions', set.session_id ?? null);
  return {
    workoutStart: workout?.started_at ?? null,
    exercise: await first(tx, EXERCISE_OF_SET, [set.session_id ?? null, set.exercise_key ?? null]),
    motion: await first(tx, 'SELECT * FROM strength_set_motion WHERE set_id = ?', [set.id ?? null]),
  };
}

async function insertRow(tx: SqlDriver, table: UndoableTable | 'strength_set_motion' | 'strength_session_exercises', row: Row): Promise<number> {
  const columns = Object.keys(row);
  const result = await tx.run(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`, Object.values(row));
  return result.lastInsertRowid;
}

/** Puts a row back under its own id, or under a new one when that was given away in the meantime. */
async function insertAgain(tx: SqlDriver, table: UndoableTable | 'strength_session_exercises', row: Row): Promise<number> {
  const { id, ...withoutId } = row;
  return insertRow(tx, table, (await rowById(tx, table, id ?? null)) === null ? row : withoutId);
}

/** Whether something entered since the deletion already covers this symptom or period. */
async function enteredAgain(tx: SqlDriver, table: UndoableTable, row: Row): Promise<boolean> {
  const start = row.start_day ?? null;
  const again =
    table === 'symptom_logs'
      ? await first(tx, 'SELECT id FROM symptom_logs WHERE day = ? AND symptom = ?', [row.day ?? null, row.symptom ?? null])
      : table === 'cycle_periods'
        ? await first(tx, 'SELECT id FROM cycle_periods WHERE start_day <= ? AND COALESCE(end_day, start_day) >= ?', [row.end_day ?? start, start])
        : null;
  return again !== null;
}

/** Deletes one entry and returns what `restoreRow` needs to bring it back; null when there was nothing to delete. */
export function removeRow(driver: SqlDriver, table: UndoableTable, id: number, nowS: number): Promise<RemovedRow | null> {
  return driver.transaction(async (tx) => {
    const row = await rowById(tx, table, id);
    if (row === null) return null;
    const set = table === 'strength_sets' ? await surroundings(tx, row) : null;
    return (await DELETE[table](tx, id, nowS)) ? { table, row, set } : null;
  });
}

/** Puts a deleted entry back; false when it no longer has a place, because its workout is gone or it was entered again. */
export function restoreRow(driver: SqlDriver, removed: RemovedRow): Promise<boolean> {
  return driver.transaction(async (tx) => {
    const { table, row, set } = removed;
    if (table === 'body_measurements' && (row.external_id ?? null) !== null) {
      const shown = await tx.run('UPDATE body_measurements SET deleted_at = NULL WHERE id = ? AND external_id = ? AND deleted_at IS NOT NULL', [row.id ?? null, row.external_id ?? null]);
      return shown.changes > 0;
    }
    if (await enteredAgain(tx, table, row)) return false;
    if (set === null) {
      await insertAgain(tx, table, row);
      return true;
    }
    const session = row.session_id ?? null;
    const workout = await rowById(tx, 'strength_sessions', session);
    if (workout === null || workout.started_at !== set.workoutStart) return false;
    if (set.exercise !== null && (await first(tx, EXERCISE_OF_SET, [session, row.exercise_key ?? null])) === null) {
      await insertAgain(tx, 'strength_session_exercises', set.exercise);
    }
    const setId = await insertAgain(tx, table, row);
    if (set.motion !== null) await insertRow(tx, 'strength_set_motion', { ...set.motion, set_id: setId });
    await tx.run(
      `DELETE FROM strength_set_tombstones WHERE id =
         (SELECT MAX(id) FROM strength_set_tombstones WHERE session_id = ? AND start_band = ? AND end_band = ?)`,
      [session, row.detected_start ?? null, row.detected_end ?? null],
    );
    return true;
  });
}
