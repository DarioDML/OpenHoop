import { ALGO, AUTO_SETS, STRENGTH_MOTION, matchSets } from '@openhoop/analytics';
import type { FoundSet } from '@openhoop/analytics';
import { overlaps, scanMotion, spanAroundDone } from './motionScan';
import { firstMotionAt, lastMotionAt } from './signals';
import { addBandSet, addStrengthSet, insertBandSet, listStrengthData, phaseOf, setMotionCursor, setStrengthSetPhase, updateStrengthSet } from './strength';
import type { DetectedSpan, MuscleGroup, SessionExercise, SetPhase, StrengthSession, StrengthSet, StrengthSetInput } from './strength';
import { computeSessionMotion, motionRow, noMotionRow, writeMotionRows } from './strengthMotion';
import type { SetMotionRow } from './strengthMotion';
import type { SqlDriver } from './store/types';

export interface Assignment {
  exerciseKey: string;
  exerciseName: string;
  muscle: MuscleGroup;
  weightKg: number;
  phase: SetPhase;
}

/** The set the wearer has ready on the screen: the next set they do is that one. */
export interface UpNext {
  exerciseKey: string;
  weightKg: number | null;
  phase: SetPhase;
}

function byTime(a: StrengthSet, b: StrengthSet): number {
  return a.doneAt - b.doneAt || a.id - b.id;
}

function unfilledRow(rows: readonly SessionExercise[], sets: readonly StrengthSet[], fromKey: string | undefined): SessionExercise | null {
  const start = Math.max(0, rows.findIndex((row) => row.exerciseKey === fromKey));
  const taken = new Map<string, number>();
  for (const [at, row] of rows.entries()) {
    const key = `${phaseOf(row.phase)}:${row.exerciseKey}`;
    const logged = sets.filter((s) => s.exerciseKey === row.exerciseKey && phaseOf(s.phase) === phaseOf(row.phase)).length;
    const before = taken.get(key) ?? 0;
    const mine = Math.min(row.sets, Math.max(0, logged - before));
    taken.set(key, before + mine);
    if (at >= start && mine < row.sets) return row;
  }
  return null;
}

/** Goes on from the exercise on the screen, else the one logged last: an exercise the wearer moved past is not filled up later. */
export function nextAssignment(session: StrengthSession, upNext: UpNext | null = null): Assignment | null {
  const rows = [...session.exercises].sort((a, b) => a.position - b.position);
  const sets = [...session.sets].sort(byTime);
  const recent = sets[sets.length - 1];
  const shown = rows.some((row) => row.exerciseKey === upNext?.exerciseKey) ? upNext?.exerciseKey : undefined;
  const current = shown ?? recent?.exerciseKey;
  const row = unfilledRow(rows, sets, current);
  const extra = row ?? rows.findLast((r) => r.exerciseKey === current) ?? recent ?? rows[rows.length - 1];
  if (rows.length === 0 || extra === undefined) return null;

  const { exerciseKey, exerciseName, muscle } = extra;
  const chosen = upNext !== null && upNext.exerciseKey === exerciseKey ? upNext : null;
  const phase = chosen?.phase ?? (row === null ? 'main' : phaseOf(row.phase));
  const planned = rows.findLast((r) => r.exerciseKey === exerciseKey && phaseOf(r.phase) === phase)?.weightKg ?? extra.weightKg;
  const last = sets.findLast((s) => s.exerciseKey === exerciseKey && phaseOf(s.phase) === phase)?.weightKg;
  return { exerciseKey, exerciseName, muscle, weightKg: chosen?.weightKg ?? last ?? planned, phase };
}

export interface AutoSetsMoment {
  offsetS: number;
  nowBand: number;
  /** Closes a set that is still going on at this time. */
  closeAt?: number;
  upNext?: UpNext | null;
}

export async function runAutoSets(driver: SqlDriver, deviceId: number, session: StrengthSession, moment: AutoSetsMoment): Promise<number> {
  const { offsetS, nowBand, closeAt } = moment;
  if (session.endedAt !== null || nextAssignment(session) === null) return 0;
  const stored = await driver.all<{ motion_cursor: number | null }>('SELECT motion_cursor FROM strength_sessions WHERE id = ?', [session.id]);
  const from = stored[0]?.motion_cursor ?? session.motionCursor ?? session.startedAt + offsetS;
  const taken = await driver.all<{ start: number; end: number }>(
    `SELECT detected_start AS start, detected_end AS end FROM strength_sets WHERE session_id = ? AND detected_start IS NOT NULL AND detected_end IS NOT NULL
     UNION ALL SELECT start_band, end_band FROM strength_set_tombstones WHERE session_id = ?`,
    [session.id, session.id],
  );
  const byHand = session.sets.filter((s) => s.detected === null).map((s) => spanAroundDone(s.doneAt + offsetS));
  const scan = await scanMotion(driver, deviceId, from, nowBand, { taken, ...(closeAt === undefined ? {} : { closeAt }) });
  if (scan.cursor === null) return 0;

  let current = session;
  let upNext = moment.upNext ?? null;
  let logged = 0;
  for (const found of scan.sets) {
    const span: DetectedSpan = { start: found.start, end: found.end };
    if (byHand.some((b) => overlaps(b, span))) continue;
    const who = nextAssignment(current, upNext);
    if (who === null) return logged;
    const input: StrengthSetInput = { ...who, reps: found.count.reps, rpe: null };
    const set = await addBandSet(driver, session.id, input, span, Math.round(found.end - offsetS));
    if (set === null) return logged;
    await writeMotionRows(driver, [motionRow(set.id, found, scan.coverage(found))]);
    current = { ...current, sets: [...current.sets, set] };
    upNext = null;
    logged += 1;
  }
  await setMotionCursor(driver, session.id, scan.cursor);
  return logged;
}

/** A set that was only just found is one the wearer has not seen yet, so a late "done" still means that set. */
const UNSEEN_SET_S = 180;
/** Too short for a rest and another set of the same exercise, so a "done" still means the last one. */
const SAME_EXERCISE_S = 60;

export async function logSetWithAutoSets(
  driver: SqlDriver,
  deviceId: number,
  session: StrengthSession,
  input: StrengthSetInput,
  nowS: number,
  offsetS: number,
): Promise<boolean> {
  const tapBand = nowS + offsetS;
  const upNext: UpNext = { exerciseKey: input.exerciseKey, weightKg: input.weightKg, phase: phaseOf(input.phase) };
  await runAutoSets(driver, deviceId, session, { offsetS, nowBand: tapBand, closeAt: tapBand, upNext });
  const fresh = (await listStrengthData(driver)).sessions.find((s) => s.id === session.id);
  if (fresh === undefined || fresh.endedAt !== null) return false;

  const known = new Set(session.sets.map((s) => s.id));
  const reachOf = (set: StrengthSet): number => {
    if (!known.has(set.id)) return UNSEEN_SET_S;
    return set.exerciseKey === input.exerciseKey ? SAME_EXERCISE_S : AUTO_SETS.doneMatchS;
  };
  const match = fresh.sets
    .filter((s): s is StrengthSet & { detected: DetectedSpan } => s.source === 'band' && s.detected !== null)
    .filter((s) => s.detected.end <= tapBand + 1 && s.detected.end >= tapBand - reachOf(s))
    .sort((a, b) => b.detected.end - a.detected.end)[0];
  if (match === undefined) return (await addStrengthSet(driver, session.id, input, nowS)) !== null;

  const { exerciseKey, exerciseName, muscle, reps, weightKg, rpe } = input;
  const updated = await updateStrengthSet(driver, match.id, { exerciseKey, exerciseName, muscle, reps, weightKg, rpe });
  if (updated && input.phase !== undefined && phaseOf(input.phase) !== phaseOf(match.phase)) await setStrengthSetPhase(driver, match.id, phaseOf(input.phase));
  return updated;
}

/**
 * Reads a finished workout again after the counting changed: sets the band logged before are replaced by the ones it
 * finds now. Sets the wearer logged or corrected keep their values, and a set they deleted stays away.
 */
async function redoSession(driver: SqlDriver, deviceId: number, session: StrengthSession, offsetS: number): Promise<void> {
  const byHand = session.sets.filter((s) => s.source === 'manual').sort(byTime);
  const byBand = session.sets.filter((s) => s.source === 'band').sort(byTime);
  const from = session.startedAt + offsetS;
  const to = (session.endedAt ?? session.startedAt) + offsetS;
  const scan = await scanMotion(driver, deviceId, from - STRENGTH_MOTION.searchS, to, { minReps: STRENGTH_MOTION.minReps, closeAt: to });
  const matched = matchSets(byHand.map((s) => ({ doneAt: s.doneAt + offsetS, reps: s.reps })), scan.sets);
  const unmatched = byHand.filter((_, i) => (matched[i] ?? null) === null).map((s) => spanAroundDone(s.doneAt + offsetS));
  const away = [...session.tombstones, ...unmatched];
  const left = scan.sets.filter((f) => !matched.includes(f) && f.count.reps >= AUTO_SETS.minReps && f.start >= from && !away.some((span) => overlaps(span, f)));

  await driver.transaction(async (tx) => {
    await tx.run("DELETE FROM strength_sets WHERE session_id = ? AND source = 'band'", [session.id]);
    const rows: SetMotionRow[] = [];
    for (const [i, set] of byHand.entries()) {
      const found = matched[i] ?? null;
      await tx.run('UPDATE strength_sets SET detected_start = ?, detected_end = ? WHERE id = ?', [found?.start ?? null, found?.end ?? null, set.id]);
      rows.push(found === null ? noMotionRow(set.id, 'unreadable') : motionRow(set.id, found, scan.coverage(found)));
    }
    for (const found of left) {
      const doneAt = Math.round(found.end - offsetS);
      const like = modelFor(found, byHand, matched, byBand);
      if (like === null) continue;
      const { exerciseKey, exerciseName, muscle, weightKg } = like;
      const id = await insertBandSet(tx, session.id, { exerciseKey, exerciseName, muscle, weightKg, reps: found.count.reps, rpe: null, phase: phaseOf(like.phase) }, { start: found.start, end: found.end }, doneAt);
      rows.push(motionRow(id, found, scan.coverage(found)));
    }
    await writeMotionRows(tx, rows);
  });
}

/** Whose exercise and weight a newly found set takes: the band set it replaces, else the set the wearer logged right before it. */
function modelFor(found: FoundSet, byHand: readonly StrengthSet[], matched: readonly (FoundSet | null)[], byBand: readonly StrengthSet[]): StrengthSet | null {
  const shared = (s: StrengthSet): number => (s.detected === null ? 0 : Math.min(s.detected.end, found.end) - Math.max(s.detected.start, found.start));
  const replaced = byBand.filter((s) => shared(s) > 0).sort((a, b) => shared(b) - shared(a))[0];
  const before = byHand.findLast((_, i) => (matched[i]?.end ?? Number.POSITIVE_INFINITY) <= found.start);
  return replaced ?? before ?? byHand[0] ?? byBand[0] ?? null;
}

/** The stream can take a moment to start, so a workout's first minute may have no motion, as long as no set was done in it. */
const LATE_START_S = 60;
const FIRST_SET_S = 30;
/** The band clock drifts and gets set, so its offset is never exact. Too short to hide a set. */
const CLOCK_SLACK_S = 15;

/** The band clock's offset during the workout: a band set has its end in both clocks. Without one, the offset of now has to do. */
function offsetDuring(session: StrengthSession, offsetNowS: number): number {
  const seen = session.sets.flatMap((s) => (s.source === 'band' && s.detected !== null ? [s.detected.end - s.doneAt] : [])).sort((a, b) => a - b);
  return Math.round(seen[Math.floor(seen.length / 2)] ?? offsetNowS);
}

export async function reanalyseStaleMotion(driver: SqlDriver, deviceId: number, offsetNowS: number): Promise<number> {
  const rows = await driver.all<{ id: number }>(
    'SELECT DISTINCT st.session_id AS id FROM strength_set_motion m JOIN strength_sets st ON st.id = m.set_id WHERE m.algo != ? ORDER BY st.session_id',
    [ALGO.strengthMotion],
  );
  if (rows.length === 0) return 0;
  const ids = new Set(rows.map((r) => r.id));
  let redone = 0;
  for (const session of (await listStrengthData(driver)).sessions.filter((s) => ids.has(s.id))) {
    const offsetS = offsetDuring(session, offsetNowS);
    const done = session.sets.map((s) => s.doneAt + offsetS);
    const start = session.startedAt + offsetS;
    const lastDone = Math.max(start, ...done);
    const latestStart = Math.max(start + CLOCK_SLACK_S, Math.min(start + LATE_START_S, ...done.map((t) => t - FIRST_SET_S)));
    const firstKept = await firstMotionAt(driver, deviceId, Math.floor(start - STRENGTH_MOTION.searchS), Math.ceil(lastDone));
    const lastKept = await lastMotionAt(driver, deviceId, Math.floor(start - STRENGTH_MOTION.searchS), Math.ceil(lastDone));
    if (firstKept === null || lastKept === null || firstKept > latestStart || lastKept + CLOCK_SLACK_S < lastDone) continue;
    const automatic = session.sets.some((s) => s.detected !== null);
    if (automatic && session.endedAt === null) continue;
    if (automatic) await redoSession(driver, deviceId, session, offsetS);
    else await computeSessionMotion(driver, deviceId, session, offsetS);
    redone += 1;
  }
  return redone;
}
