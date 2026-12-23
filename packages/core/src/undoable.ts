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
  /** What the band's movement said about a strength set; it is deleted along with the set. */
  motion: Row | null;
}

const DELETE: Readonly<Record<UndoableTable, (tx: SqlDriver, id: number, nowS: number) => Promise<boolean>>> = {
  body_measurements: deleteBodyMeasurement,
  cycle_periods: deletePeriod,
  symptom_logs: deleteSymptom,
  journal_notes: deleteJournalNote,
  lab_results: deleteLabResult,
  strength_sets: deleteStrengthSet,
};

async function rowById(tx: SqlDriver, table: UndoableTable, id: SqlValue): Promise<Row | null> {
  const rows = await tx.all<Row>(`SELECT * FROM ${table} WHERE id = ?`, [id]);
  return rows[0] ?? null;
}

async function insertRow(tx: SqlDriver, table: UndoableTable | 'strength_set_motion', row: Row): Promise<number> {
  const columns = Object.keys(row);
  const result = await tx.run(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`, Object.values(row));
  return result.lastInsertRowid;
}

/** Deletes one entry and returns what `restoreRow` needs to bring it back; null when there was nothing to delete. */
export function removeRow(driver: SqlDriver, table: UndoableTable, id: number, nowS: number): Promise<RemovedRow | null> {
  return driver.transaction(async (tx) => {
    const row = await rowById(tx, table, id);
    if (row === null) return null;
    const motion = table === 'strength_sets' ? ((await tx.all<Row>('SELECT * FROM strength_set_motion WHERE set_id = ?', [id]))[0] ?? null) : null;
    return (await DELETE[table](tx, id, nowS)) ? { table, row, motion } : null;
  });
}

/** Puts a deleted entry back; false when it no longer has a place, because its workout is gone or it was entered again. */
export function restoreRow(driver: SqlDriver, removed: RemovedRow): Promise<boolean> {
  return driver.transaction(async (tx) => {
    const { table, row, motion } = removed;
    const id = row.id ?? null;
    if (table === 'body_measurements' && (row.external_id ?? null) !== null) {
      const shown = await tx.run('UPDATE body_measurements SET deleted_at = NULL WHERE id = ? AND external_id = ? AND deleted_at IS NOT NULL', [id, row.external_id ?? null]);
      return shown.changes > 0;
    }
    if (table === 'symptom_logs') {
      const again = await tx.all<Row>('SELECT id FROM symptom_logs WHERE day = ? AND symptom = ?', [row.day ?? null, row.symptom ?? null]);
      if (again.length > 0) return false;
    }
    if (table === 'strength_sets') {
      const session = await tx.all<Row>('SELECT id FROM strength_sessions WHERE id = ?', [row.session_id ?? null]);
      if (session.length === 0) return false;
    }
    const { id: _id, ...withoutId } = row;
    const restoredId = await insertRow(tx, table, (await rowById(tx, table, id)) === null ? row : withoutId);
    if (motion !== null) await insertRow(tx, 'strength_set_motion', { ...motion, set_id: restoredId });
    if (table === 'strength_sets') {
      await tx.run(
        `DELETE FROM strength_set_tombstones WHERE id =
           (SELECT MAX(id) FROM strength_set_tombstones WHERE session_id = ? AND start_band = ? AND end_band = ?)`,
        [row.session_id ?? null, row.detected_start ?? null, row.detected_end ?? null],
      );
    }
    return true;
  });
}
