import { ALGO, AUTO_SETS, findSets, stepDelta } from '@openhoop/analytics';
import type { FoundSet, MotionSecond, SensorOrientation } from '@openhoop/analytics';
import { imuBetween } from './signals';
import { addBandSet, addStrengthSet, listStrengthData, phaseOf, setMotionCursor, setStrengthSetPhase, updateStrengthSet } from './strength';
import type { DetectedSpan, MuscleGroup, SetPhase, StrengthSession, StrengthSet, StrengthSetInput } from './strength';
import { orientedMotionSecond } from './strengthMotion';
import type { SqlDriver } from './store/types';

export interface Assignment {
  exerciseKey: string;
  exerciseName: string;
  muscle: MuscleGroup;
  weightKg: number;
  phase: SetPhase;
}

function byTime(a: StrengthSet, b: StrengthSet): number {
  return a.doneAt - b.doneAt || a.id - b.id;
}

export function nextAssignment(session: StrengthSession): Assignment | null {
  const rows = [...session.exercises].sort((a, b) => a.position - b.position);
  const last = rows[rows.length - 1];
  if (last === undefined) return null;
  const sets = [...session.sets].sort(byTime);
  const weightOf = (key: string, phase: SetPhase, planned: number): number =>
    [...sets].reverse().find((s) => s.exerciseKey === key && phaseOf(s.phase) === phase)?.weightKg ?? planned;

  const taken = new Map<string, number>();
  for (const row of rows) {
    const phase = phaseOf(row.phase);
    const key = `${phase}:${row.exerciseKey}`;
    const logged = sets.filter((s) => s.exerciseKey === row.exerciseKey && phaseOf(s.phase) === phase).length;
    const before = taken.get(key) ?? 0;
    const mine = Math.min(row.sets, Math.max(0, logged - before));
    taken.set(key, before + mine);
    if (mine < row.sets) return { exerciseKey: row.exerciseKey, exerciseName: row.exerciseName, muscle: row.muscle, weightKg: weightOf(row.exerciseKey, phase, row.weightKg), phase };
  }

  const recent = sets[sets.length - 1];
  const extra = recent ?? last;
  const planned = rows.filter((r) => r.exerciseKey === extra.exerciseKey && phaseOf(r.phase) === 'main').at(-1)?.weightKg ?? extra.weightKg;
  return { exerciseKey: extra.exerciseKey, exerciseName: extra.exerciseName, muscle: extra.muscle, weightKg: weightOf(extra.exerciseKey, 'main', planned), phase: 'main' };
}

async function stepTimesBetween(driver: SqlDriver, deviceId: number, from: number, to: number): Promise<number[]> {
  const rows = await driver.all<{ t: number; source: string; steps: number }>(
    'SELECT t, source, steps FROM samples_1hz WHERE device_id = ? AND t BETWEEN ? AND ? AND steps IS NOT NULL ORDER BY source, t',
    [deviceId, Math.floor(from) - 1, Math.ceil(to)],
  );
  const times: number[] = [];
  let previous: { source: string; steps: number } | null = null;
  for (const row of rows) {
    if (previous !== null && previous.source === row.source && stepDelta(previous.steps, row.steps) > 0) times.push(row.t);
    previous = row;
  }
  return times;
}

function overlaps(a: DetectedSpan, b: DetectedSpan): boolean {
  return a.start < b.end && b.start < a.end;
}

function coverage(seconds: readonly MotionSecond[], span: DetectedSpan): number {
  const from = Math.floor(span.start);
  const to = Math.ceil(span.end);
  const present = seconds.filter((s) => s.t >= from && s.t < to).length;
  return Math.min(1, present / Math.max(1, to - from));
}

async function writeMotion(driver: SqlDriver, setId: number, found: FoundSet, seconds: readonly MotionSecond[]): Promise<void> {
  const { count } = found;
  await driver.run(
    `INSERT OR REPLACE INTO strength_set_motion (set_id, status, reps_detected, tut_s, tempo_s, velocity_loss, coverage, factor, algo, confidence)
     VALUES (?, 'readable', ?, ?, ?, ?, ?, 1, ?, ?)`,
    [setId, count.reps, count.tutS, count.tempoS > 0 ? count.tempoS : null, count.intensityDrop, coverage(seconds, found), ALGO.autoSets, count.confidence],
  );
}

export async function runAutoSets(
  driver: SqlDriver,
  deviceId: number,
  session: StrengthSession,
  offsetS: number,
  nowBand: number,
  orientation: SensorOrientation,
  closeAt?: number,
): Promise<number> {
  if (session.endedAt !== null || nextAssignment(session) === null) return 0;
  const stored = await driver.all<{ motion_cursor: number | null }>('SELECT motion_cursor FROM strength_sessions WHERE id = ?', [session.id]);
  const from = stored[0]?.motion_cursor ?? session.motionCursor ?? session.startedAt + offsetS;
  const context = AUTO_SETS.quietLookbackS + AUTO_SETS.gravityWindowS + AUTO_SETS.periodSpanS;
  const seconds = (await imuBetween(driver, deviceId, Math.floor(from - context), Math.ceil(nowBand))).map((s) => orientedMotionSecond(s, orientation));
  const lastT = seconds[seconds.length - 1]?.t;
  if (lastT === undefined) return 0;
  const to = Math.min(nowBand, lastT + 1);
  if (to <= from) return 0;

  const stepTimes = await stepTimesBetween(driver, deviceId, from - AUTO_SETS.stepGuardS, to + AUTO_SETS.stepGuardS);
  const scan = findSets(seconds, from, to, stepTimes, closeAt);
  const blocked = [
    ...session.sets.map((s) => s.detected ?? { start: s.doneAt + offsetS - AUTO_SETS.doneMatchS, end: s.doneAt + offsetS }),
    ...session.tombstones,
  ];

  let current = session;
  let logged = 0;
  for (const found of scan.sets) {
    const span = { start: found.start, end: found.end };
    if (blocked.some((b) => overlaps(b, span))) continue;
    const who = nextAssignment(current);
    if (who === null) return logged;
    const input: StrengthSetInput = { ...who, reps: found.count.reps, rpe: null };
    const set = await addBandSet(driver, session.id, input, span, Math.round(found.end - offsetS));
    if (set === null) return logged;
    await writeMotion(driver, set.id, found, seconds);
    current = { ...current, sets: [...current.sets, set] };
    logged += 1;
  }
  await setMotionCursor(driver, session.id, scan.cursor);
  return logged;
}

export async function logSetWithAutoSets(
  driver: SqlDriver,
  deviceId: number,
  session: StrengthSession,
  input: StrengthSetInput,
  nowS: number,
  offsetS: number,
  orientation: SensorOrientation,
): Promise<boolean> {
  const tapBand = nowS + offsetS;
  await runAutoSets(driver, deviceId, session, offsetS, tapBand, orientation, tapBand);
  const fresh = (await listStrengthData(driver)).sessions.find((s) => s.id === session.id);
  if (fresh === undefined || fresh.endedAt !== null) return false;

  const reach = AUTO_SETS.endTrimS + 1;
  const match = fresh.sets
    .filter((s): s is StrengthSet & { detected: DetectedSpan } => s.source === 'band' && s.detected !== null)
    .filter((s) => s.detected.end >= tapBand - AUTO_SETS.doneMatchS && s.detected.end <= tapBand + reach)
    .sort((a, b) => Math.abs(a.detected.end - tapBand) - Math.abs(b.detected.end - tapBand))[0];
  if (match === undefined) return (await addStrengthSet(driver, session.id, input, nowS)) !== null;

  const { exerciseKey, exerciseName, muscle, reps, weightKg, rpe } = input;
  const updated = await updateStrengthSet(driver, match.id, { exerciseKey, exerciseName, muscle, reps, weightKg, rpe });
  if (updated && input.phase !== undefined && phaseOf(input.phase) !== phaseOf(match.phase)) await setStrengthSetPhase(driver, match.id, phaseOf(input.phase));
  return updated;
}
