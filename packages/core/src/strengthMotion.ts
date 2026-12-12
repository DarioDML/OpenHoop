import { ALGO, STRENGTH_MOTION, liveBoutSettled, matchSets, wristMovementG } from '@openhoop/analytics';
import type { FoundSet, MotionSecond } from '@openhoop/analytics';
import { GYRO_INVALID } from '@openhoop/protocol';
import { scanMotion } from './motionScan';
import type { ImuSecond } from './signals';
import { ACCEL_LSB_PER_G, imuBetween } from './signals';
import type { StrengthSession } from './strength';
import { listStrengthData } from './strength';
import type { SqlDriver, SqlValue } from './store/types';

const GYRO_LSB_PER_DPS = 16.384;
const DONE_PAD_S = 5;
/** A set logged just before its first rep still has to be done. */
const LAST_SET_S = 60;
const ECG_MIN_COVERAGE = 0.5;

export type SetMotionStatus = 'readable' | 'unreadable' | 'none' | 'unmatched';

export type MotionConfidence = 'high' | 'low';

export interface SetMotionRow {
  setId: number;
  confidence: MotionConfidence | null;
  status: SetMotionStatus;
  repsDetected: number | null;
  tutS: number | null;
  tempoS: number | null;
  intensityDrop: number | null;
  coverage: number;
  factor: number;
  algo: string;
}

export function toMotionSecond(s: ImuSecond): MotionSecond {
  const g = (axis: readonly number[]): number[] => axis.map((v) => v / ACCEL_LSB_PER_G);
  const dps = (axis: readonly number[]): number[] => axis.map((v) => (v === GYRO_INVALID ? Number.NaN : v / GYRO_LSB_PER_DPS));
  return { t: s.t, rateHz: s.rateHz, accel: [g(s.accel[0]), g(s.accel[1]), g(s.accel[2])], gyro: [dps(s.gyro[0]), dps(s.gyro[1]), dps(s.gyro[2])] };
}

export function motionRow(setId: number, found: FoundSet, coverage: number): SetMotionRow {
  const { reps, confidence, tutS, tempoS, intensityDrop } = found.count;
  return { setId, confidence, status: 'readable', repsDetected: reps, tutS, tempoS, intensityDrop, coverage, factor: 1, algo: ALGO.strengthMotion };
}

export function noMotionRow(setId: number, status: 'unreadable' | 'none' | 'unmatched'): SetMotionRow {
  return { setId, confidence: null, status, repsDetected: null, tutS: null, tempoS: null, intensityDrop: null, coverage: 0, factor: 1, algo: ALGO.strengthMotion };
}

export async function writeMotionRows(driver: SqlDriver, rows: readonly SetMotionRow[]): Promise<void> {
  for (const r of rows) {
    await driver.run(
      `INSERT OR REPLACE INTO strength_set_motion (set_id, status, reps_detected, tut_s, tempo_s, velocity_loss, coverage, factor, algo, confidence)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [r.setId, r.status, r.repsDetected, r.tutS, r.tempoS !== null && r.tempoS > 0 ? r.tempoS : null, r.intensityDrop, r.coverage, r.factor, r.algo, r.confidence],
    );
  }
}

const RECENT_S = 300;

export interface SessionMotionOptions {
  /** Only the sets of the last minutes, as while a workout runs: earlier ones are done. */
  recentOnly?: boolean;
}

export async function computeSessionMotion(driver: SqlDriver, deviceId: number, session: StrengthSession, offsetS: number, options: SessionMotionOptions = {}): Promise<SetMotionRow[]> {
  const byHand = session.sets.filter((s) => s.detected === null).sort((a, b) => a.doneAt - b.doneAt || a.id - b.id);
  const newest = byHand[byHand.length - 1];
  if (newest === undefined) return [];
  const sets = options.recentOnly === true ? byHand.filter((s) => s.doneAt >= newest.doneAt - RECENT_S) : byHand;
  const oldest = sets[0] ?? newest;
  const from = Math.max(session.startedAt, options.recentOnly === true ? oldest.doneAt - RECENT_S : session.startedAt) + offsetS - STRENGTH_MOTION.searchS;
  const to = newest.doneAt + offsetS + LAST_SET_S;
  const taken = session.sets.flatMap((s) => (s.detected === null ? [] : [s.detected]));
  const scan = await scanMotion(driver, deviceId, from, to, { minReps: STRENGTH_MOTION.minReps, taken, closeAt: to });
  const matched = matchSets(sets.map((s) => ({ doneAt: s.doneAt + offsetS, reps: s.reps })), scan.sets);
  const nothingFits = scan.sets.length > 0 && matched.every((m) => m === null);
  const rows = sets.map((set, i) => {
    const found = matched[i] ?? null;
    if (found !== null) return motionRow(set.id, found, scan.coverage(found));
    if (nothingFits) return noMotionRow(set.id, 'unmatched');
    const doneBand = set.doneAt + offsetS;
    return noMotionRow(set.id, scan.coverage({ start: doneBand - STRENGTH_MOTION.searchS, end: doneBand + 1 }) > 0 ? 'unreadable' : 'none');
  });
  await driver.transaction((tx) => writeMotionRows(tx, rows));
  return rows;
}

export async function liveRepCount(driver: SqlDriver, deviceId: number, after: number, nowBand: number): Promise<number | null> {
  const from = Math.max(after, nowBand - STRENGTH_MOTION.searchS);
  const { sets } = await scanMotion(driver, deviceId, from, nowBand, { minReps: STRENGTH_MOTION.minReps, closeAt: nowBand });
  const last = sets[sets.length - 1];
  return last === undefined || !liveBoutSettled(last.end, nowBand * 1000) ? null : last.count.reps;
}

function rowFromDb(row: Record<string, SqlValue>): SetMotionRow | null {
  const { set_id: setId, status, reps_detected: reps, tut_s: tut, tempo_s: tempo, velocity_loss: loss, coverage, factor, algo, confidence } = row;
  if (typeof setId !== 'number' || typeof coverage !== 'number' || typeof factor !== 'number' || typeof algo !== 'string') return null;
  if (status !== 'readable' && status !== 'unreadable' && status !== 'none' && status !== 'unmatched') return null;
  const n = (v: SqlValue | undefined): number | null => (typeof v === 'number' ? v : null);
  return { setId, confidence: confidence === 'high' || confidence === 'low' ? confidence : null, status, repsDetected: n(reps), tutS: n(tut), tempoS: n(tempo), intensityDrop: n(loss), coverage, factor, algo };
}

export async function listSetMotion(driver: SqlDriver, sessionIds: readonly number[]): Promise<Map<number, SetMotionRow>> {
  const out = new Map<number, SetMotionRow>();
  if (sessionIds.length === 0) return out;
  const rows = await driver.all<Record<string, SqlValue>>(
    `SELECT m.* FROM strength_set_motion m JOIN strength_sets s ON s.id = m.set_id WHERE s.session_id IN (${sessionIds.map(() => '?').join(', ')})`,
    [...sessionIds],
  );
  for (const row of rows) {
    const parsed = rowFromDb(row);
    if (parsed !== null) out.set(parsed.setId, parsed);
  }
  return out;
}

export async function sessionsNeedingMotion(driver: SqlDriver, fromBand: number, toBand: number, offsetS: number): Promise<number[]> {
  const rows = await driver.all<{ id: number }>(
    `SELECT s.id FROM strength_sessions s
     WHERE s.started_at + ? - ? <= ?
       AND COALESCE((SELECT MAX(done_at) FROM strength_sets WHERE session_id = s.id), s.started_at) + ? + ? >= ?
       AND EXISTS (
         SELECT 1 FROM strength_sets st LEFT JOIN strength_set_motion m ON m.set_id = st.id
         WHERE st.session_id = s.id AND st.detected_start IS NULL AND (m.status IS NULL OR m.status != 'readable')
       )
     ORDER BY s.started_at`,
    [offsetS, STRENGTH_MOTION.searchS, toBand, offsetS, DONE_PAD_S, fromBand],
  );
  return rows.map((r) => r.id);
}

export async function computeEcgMovement(
  driver: SqlDriver,
  deviceId: number,
  fromBand: number,
  toBand: number,
  offsetS: number,
  opts: { replace: boolean } = { replace: false },
): Promise<number> {
  const missing = opts.replace ? '' : ' AND movement_g IS NULL';
  const rows = await driver.all<{ id: number; t: number; duration_ms: number }>(
    `SELECT id, t, duration_ms FROM ecg_recordings WHERE device_id = ?${missing} AND t + ? <= ? AND t + ? + duration_ms / 1000.0 >= ?`,
    [deviceId, offsetS, toBand, offsetS, fromBand],
  );
  let updated = 0;
  for (const row of rows) {
    const from = row.t + offsetS;
    const to = from + row.duration_ms / 1000;
    const seconds = (await imuBetween(driver, deviceId, Math.floor(from) - STRENGTH_MOTION.gravityWindowS, Math.ceil(to) + STRENGTH_MOTION.gravityWindowS)).map(toMotionSecond);
    const expected = Math.max(1, Math.ceil(to) - Math.floor(from));
    const present = seconds.filter((s) => s.t >= Math.floor(from) && s.t < to).length;
    if (present / expected < ECG_MIN_COVERAGE) continue;
    const movement = wristMovementG(seconds, from, to);
    if (movement === null) continue;
    updated += (await driver.run(`UPDATE ecg_recordings SET movement_g = ? WHERE id = ?${missing}`, [movement, row.id])).changes;
  }
  return updated;
}

export async function afterSignals(
  driver: SqlDriver,
  deviceId: number,
  range: { from: number; to: number },
  offsetS: number,
): Promise<{ sessions: number; ecg: number }> {
  const ids = await sessionsNeedingMotion(driver, range.from, range.to, offsetS);
  if (ids.length > 0) {
    const sessions = (await listStrengthData(driver)).sessions.filter((s) => ids.includes(s.id));
    for (const session of sessions) await computeSessionMotion(driver, deviceId, session, offsetS);
  }
  const ecg = await computeEcgMovement(driver, deviceId, range.from, range.to, offsetS);
  return { sessions: ids.length, ecg };
}
