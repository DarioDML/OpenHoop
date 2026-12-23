import type {
  SESSION_RPE_RANGE as CoreSessionRpeRange,
  STRENGTH_LIMITS as CoreLimits,
  CustomExercise,
  MuscleGroup,
  PlannedExercise,
  SessionExercise,
  SetPhase,
  StrengthSession,
  StrengthSet,
} from '@openhoop/core';
import { SET_PHASES, phaseOf } from '@openhoop/core/set-phases';

import { activityMetrics, loadModelFor, type HrPoint, type LoadReference, type SensorOrientation, type StrapPlacement } from '@openhoop/analytics';
import type { Wrist } from '@openhoop/protocol';

import { formatNumber } from '@/lib/format';
import { weightIn, weightToKg } from '@/lib/units';

import { addDays, weekStart } from './derived';
import type { HeartRatePoint, Language, Units } from './types';
import type { WearLocation } from './userData';

export const MUSCLE_GROUPS = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'quads', 'hamstrings', 'glutes', 'calves', 'core'] as const satisfies readonly MuscleGroup[];

export const MUSCLE_GROUPS_COMPLETE: [Exclude<MuscleGroup, (typeof MUSCLE_GROUPS)[number]>] extends [never] ? true : false = true;

export const STRENGTH_LIMITS = {
  nameLength: { min: 1, max: 40 },
  templateNameLength: { min: 1, max: 60 },
  sets: { min: 1, max: 20 },
  reps: { min: 1, max: 100 },
  weightKg: { min: 0, max: 1000 },
  rpe: { min: 1, max: 10 },
  items: { max: 30 },
} as const satisfies typeof CoreLimits;

export const LIBRARY = [
  { id: 'bench_press', muscle: 'chest' },
  { id: 'incline_dumbbell_press', muscle: 'chest' },
  { id: 'push_up', muscle: 'chest' },
  { id: 'cable_fly', muscle: 'chest' },
  { id: 'deadlift', muscle: 'back' },
  { id: 'barbell_row', muscle: 'back' },
  { id: 'pull_up', muscle: 'back' },
  { id: 'lat_pulldown', muscle: 'back' },
  { id: 'seated_cable_row', muscle: 'back' },
  { id: 'overhead_press', muscle: 'shoulders' },
  { id: 'lateral_raise', muscle: 'shoulders' },
  { id: 'face_pull', muscle: 'shoulders' },
  { id: 'barbell_curl', muscle: 'biceps' },
  { id: 'hammer_curl', muscle: 'biceps' },
  { id: 'triceps_pushdown', muscle: 'triceps' },
  { id: 'skull_crusher', muscle: 'triceps' },
  { id: 'bench_dip', muscle: 'triceps' },
  { id: 'back_squat', muscle: 'quads' },
  { id: 'front_squat', muscle: 'quads' },
  { id: 'leg_press', muscle: 'quads', wristQuiet: true },
  { id: 'walking_lunge', muscle: 'quads' },
  { id: 'leg_extension', muscle: 'quads', wristQuiet: true },
  { id: 'romanian_deadlift', muscle: 'hamstrings' },
  { id: 'leg_curl', muscle: 'hamstrings', wristQuiet: true },
  { id: 'hip_thrust', muscle: 'glutes' },
  { id: 'glute_bridge', muscle: 'glutes' },
  { id: 'hip_abduction', muscle: 'glutes', wristQuiet: true },
  { id: 'standing_calf_raise', muscle: 'calves', wristQuiet: true },
  { id: 'seated_calf_raise', muscle: 'calves', wristQuiet: true },
  { id: 'crunch', muscle: 'core' },
  { id: 'hanging_leg_raise', muscle: 'core' },
  { id: 'cable_crunch', muscle: 'core' },
  { id: 'plank', muscle: 'core', wristQuiet: true },
  { id: 'kettlebell_swing', muscle: 'glutes' },
  { id: 'goblet_squat', muscle: 'quads' },
  { id: 'kettlebell_press', muscle: 'shoulders' },
  { id: 'kettlebell_row', muscle: 'back' },
  { id: 'turkish_get_up', muscle: 'core' },
] as const satisfies ReadonlyArray<{ id: string; muscle: MuscleGroup; wristQuiet?: boolean }>;

export type LibraryId = (typeof LIBRARY)[number]['id'];

export const LIBRARY_PREFIX = 'lib:';
export const CUSTOM_PREFIX = 'custom:';

export interface ExerciseRef {
  key: string;
  name: string;
  muscle: MuscleGroup;
  custom: boolean;
}

export function isLibraryId(value: string): value is LibraryId {
  return LIBRARY.some((entry) => entry.id === value);
}

export function libraryIdOf(key: string): LibraryId | null {
  if (!key.startsWith(LIBRARY_PREFIX)) return null;
  const id = key.slice(LIBRARY_PREFIX.length);
  return isLibraryId(id) ? id : null;
}

export function isWristQuiet(key: string): boolean {
  const id = libraryIdOf(key);
  if (id === null) return false;
  const entry: { id: string; wristQuiet?: boolean } | undefined = LIBRARY.find((item) => item.id === id);
  return entry?.wristQuiet === true;
}

export { SET_PHASES, phaseOf };
export type { SetPhase };

export function isWorkingSet(set: { phase?: SetPhase }): boolean {
  return phaseOf(set.phase) !== 'warmup';
}

export function workingSets<T extends { phase?: SetPhase }>(sets: readonly T[]): T[] {
  return sets.filter(isWorkingSet);
}

export interface PlanSet {
  phase: SetPhase;
  reps: number;
  weightKg: number;
}

type PlanBlock = Pick<PlannedExercise, 'sets' | 'reps' | 'weightKg' | 'phase'>;

export function expandPlan(items: readonly PlanBlock[]): PlanSet[] {
  return items.flatMap((item) => Array.from({ length: Math.max(0, item.sets) }, (): PlanSet => ({ phase: phaseOf(item.phase), reps: item.reps, weightKg: item.weightKg })));
}

function samePlanSet(a: PlanSet, b: PlanSet): boolean {
  return a.phase === b.phase && a.reps === b.reps && Math.abs(a.weightKg - b.weightKg) < 0.0005;
}

export function compressPlan(ref: Pick<PlannedExercise, 'exerciseKey' | 'exerciseName' | 'muscle'>, sets: readonly PlanSet[]): PlannedExercise[] {
  const items: PlannedExercise[] = [];
  for (const set of sets) {
    const last = items[items.length - 1];
    if (last !== undefined && last.sets < STRENGTH_LIMITS.sets.max && samePlanSet({ phase: phaseOf(last.phase), reps: last.reps, weightKg: last.weightKg }, set)) {
      items[items.length - 1] = { ...last, sets: last.sets + 1 };
      continue;
    }
    const base = { exerciseKey: ref.exerciseKey, exerciseName: ref.exerciseName, muscle: ref.muscle, sets: 1, reps: set.reps, weightKg: set.weightKg };
    items.push(set.phase === 'main' ? base : { ...base, phase: set.phase });
  }
  return items;
}

export interface ExerciseGroup<T> {
  exerciseKey: string;
  items: T[];
}

export function groupExercises<T extends { exerciseKey: string }>(items: readonly T[]): Array<ExerciseGroup<T>> {
  const groups: Array<ExerciseGroup<T>> = [];
  const byKey = new Map<string, ExerciseGroup<T>>();
  for (const item of items) {
    const found = byKey.get(item.exerciseKey);
    if (found !== undefined) {
      found.items.push(item);
      continue;
    }
    const group: ExerciseGroup<T> = { exerciseKey: item.exerciseKey, items: [item] };
    byKey.set(item.exerciseKey, group);
    groups.push(group);
  }
  return groups;
}

export interface SetMark {
  phase: SetPhase;
  n: number;
}

export function setMarks(phases: readonly SetPhase[]): SetMark[] {
  const seen: Record<SetPhase, number> = { warmup: 0, main: 0, dropset: 0, cooldown: 0 };
  return phases.map((phase) => {
    seen[phase] += 1;
    return { phase, n: seen[phase] };
  });
}

export interface PlanSummary {
  counts: Record<SetPhase, number>;
  working: PlanSet | null;
}

// `working` is set only when every working set is identical and there are no drop or cool-down sets.
export function planSummary(sets: readonly PlanSet[]): PlanSummary {
  const counts: Record<SetPhase, number> = { warmup: 0, main: 0, dropset: 0, cooldown: 0 };
  for (const set of sets) counts[set.phase] += 1;
  const main = sets.filter((set) => set.phase === 'main');
  const first = main[0];
  const uniform = first !== undefined && main.every((set) => samePlanSet(set, first)) && counts.dropset === 0 && counts.cooldown === 0;
  return { counts, working: uniform ? first : null };
}

export interface PlannedSetDraft extends SetDraft {
  phase: SetPhase;
  storedKg: number;
}

export function suggestPlannedSet(
  exercise: Pick<SessionExercise, 'exerciseKey' | 'reps' | 'weightKg'>,
  plan: readonly PlanSet[],
  sets: readonly StrengthSet[],
  units: Units = 'metric',
): PlannedSetDraft {
  const logged = sets.filter((set) => set.exerciseKey === exercise.exerciseKey);
  const at = logged.length;
  const target: PlanSet = plan[at] ?? plan[plan.length - 1] ?? { phase: 'main', reps: exercise.reps, weightKg: exercise.weightKg };
  const previous = plan[at - 1];
  const lastLogged = logged[at - 1];
  const carry = lastLogged !== undefined && (previous === undefined || samePlanSet(previous, target));
  const source = carry ? lastLogged : target;
  return { reps: `${source.reps}`, weight: weightInputText(source.weightKg, units), rpe: '', phase: target.phase, storedKg: source.weightKg };
}

export interface NextSet {
  key: string;
  exerciseName: string;
  muscle: SessionExercise['muscle'];
  draft: SetDraft;
  storedKg: number;
  phase: SetPhase;
  slot: string;
  marks: SetMark[];
  done: number;
  target: number;
  valid: boolean;
}

/** The set the live screen's done button would log next for this exercise, with the draft and set type as they stand. */
export function nextSetOf(
  group: ExerciseGroup<SessionExercise>,
  sets: readonly StrengthSet[],
  drafts: Readonly<Record<string, SetDraft>>,
  phases: Readonly<Record<string, SetPhase>>,
  units: Units = 'metric',
): NextSet | null {
  const item = group.items[0];
  if (item === undefined) return null;
  const key = group.exerciseKey;
  const done = sets.filter((set) => set.exerciseKey === key).map((set) => phaseOf(set.phase));
  const plan = expandPlan(group.items);
  const suggestion = suggestPlannedSet(item, plan, sets, units);
  const draft = drafts[key] ?? { reps: suggestion.reps, weight: suggestion.weight, rpe: suggestion.rpe };
  const slot = `${key}:${done.length}`;
  const phase = phases[slot] ?? suggestion.phase;
  const marks = setMarks([...done, phase, ...plan.slice(done.length + 1).map((set) => set.phase)]);
  return {
    key,
    exerciseName: item.exerciseName,
    muscle: item.muscle,
    draft,
    storedKg: suggestion.storedKg,
    phase,
    slot,
    marks,
    done: done.length,
    target: Math.max(plan.length, done.length + 1),
    valid: validateSetDraft(draft, units, suggestion.storedKg).ok,
  };
}

export function phaseChangeVolumeKg(set: { reps: number; weightKg: number; phase?: SetPhase }, to: SetPhase): number {
  const before = isWorkingSet(set) ? setVolumeKg(set) : 0;
  const after = isWorkingSet({ phase: to }) ? setVolumeKg(set) : 0;
  return after - before;
}

const PLACEMENT: Readonly<Record<WearLocation, StrapPlacement>> = {
  wrist: 'wrist',
  bicep: 'bicep',
  torso: 'torso',
  waist: 'torso',
  calf: 'leg',
};

export function sensorOrientationFor(location: WearLocation | null, wrist: Wrist, face: SensorOrientation['face'] = 'top'): SensorOrientation {
  return { wrist, face, placement: location === null ? 'wrist' : PLACEMENT[location] };
}

export function selectsWrist(orientation: SensorOrientation): boolean {
  return orientation.placement === 'wrist';
}

export function exerciseRefs(custom: readonly CustomExercise[], libraryName: (id: LibraryId) => string): ExerciseRef[] {
  const built = LIBRARY.map((entry): ExerciseRef => ({ key: `${LIBRARY_PREFIX}${entry.id}`, name: libraryName(entry.id), muscle: entry.muscle, custom: false }));
  const own = custom.map((entry): ExerciseRef => ({ key: `${CUSTOM_PREFIX}${entry.id}`, name: entry.name, muscle: entry.muscle, custom: true }));
  return [...built, ...own];
}

export function exerciseLabel(key: string, storedName: string, libraryName: (id: LibraryId) => string): string {
  const id = libraryIdOf(key);
  return id === null ? storedName : libraryName(id);
}

export const DEFAULT_TARGET = { sets: 3, reps: 8, weightKg: 0 } as const;

export function planned(ref: ExerciseRef, target: { sets: number; reps: number; weightKg: number } = DEFAULT_TARGET): PlannedExercise {
  return { exerciseKey: ref.key, exerciseName: ref.name, muscle: ref.muscle, sets: target.sets, reps: target.reps, weightKg: target.weightKg };
}

const INTEGER = /^\d{1,3}$/;
const DECIMAL = /^\d{1,4}([.,]\d{1,2})?$/;
const RPE = /^\d{1,2}([.,][05])?$/;

function parseInteger(text: string, limits: { readonly min: number; readonly max: number }): number | null {
  const trimmed = text.trim();
  if (!INTEGER.test(trimmed)) return null;
  const value = Number(trimmed);
  return value >= limits.min && value <= limits.max ? value : null;
}

export function roundKg(kg: number): number {
  return Math.round(kg * 1000) / 1000;
}

function parseWeight(text: string, units: Units): number | null {
  const trimmed = text.trim();
  if (!DECIMAL.test(trimmed)) return null;
  const kg = roundKg(weightToKg(Number(trimmed.replace(',', '.')), units));
  return kg >= STRENGTH_LIMITS.weightKg.min && kg <= STRENGTH_LIMITS.weightKg.max ? kg : null;
}

export function weightInputText(kg: number, units: Units): string {
  return `${Math.round(weightIn(kg, units) * 100) / 100}`;
}

function parseRpe(text: string): number | null {
  const trimmed = text.trim();
  if (!RPE.test(trimmed)) return null;
  const value = Number(trimmed.replace(',', '.'));
  return value >= STRENGTH_LIMITS.rpe.min && value <= STRENGTH_LIMITS.rpe.max ? value : null;
}

export function cleanName(text: string, limits: { readonly min: number; readonly max: number }): string | null {
  const name = text.replace(/\s+/g, ' ').trim();
  if (name.length < limits.min || name.length > limits.max) return null;
  return /[\u0000-\u001f\u007f]/.test(name) ? null : name;
}

export type SetField = 'reps' | 'weight' | 'rpe';

export interface SetDraft {
  reps: string;
  weight: string;
  rpe: string;
}

export interface SetValues {
  reps: number;
  weightKg: number;
  rpe: number | null;
}

export type SetValidation = { ok: true; value: SetValues } | { ok: false; invalid: SetField[] };

function weightOf(text: string, units: Units, storedKg: number | undefined): number | null {
  if (storedKg !== undefined && text.trim() === weightInputText(storedKg, units)) return storedKg;
  return parseWeight(text, units);
}

export function validateSetDraft(draft: SetDraft, units: Units = 'metric', storedKg?: number): SetValidation {
  const invalid: SetField[] = [];
  const reps = parseInteger(draft.reps, STRENGTH_LIMITS.reps);
  if (reps === null) invalid.push('reps');
  const weightKg = weightOf(draft.weight, units, storedKg);
  if (weightKg === null) invalid.push('weight');
  let rpe: number | null = null;
  if (draft.rpe.trim() !== '') {
    rpe = parseRpe(draft.rpe);
    if (rpe === null) invalid.push('rpe');
  }
  if (invalid.length > 0 || reps === null || weightKg === null) return { ok: false, invalid };
  return { ok: true, value: { reps, weightKg, rpe } };
}

export type TargetField = 'sets' | 'reps' | 'weight';

export interface TargetDraft {
  sets: string;
  reps: string;
  weight: string;
}

export interface TargetValues {
  sets: number;
  reps: number;
  weightKg: number;
}

export type TargetValidation = { ok: true; value: TargetValues } | { ok: false; invalid: TargetField[] };

export function validateTargetDraft(draft: TargetDraft, units: Units = 'metric', storedKg?: number): TargetValidation {
  const invalid: TargetField[] = [];
  const sets = parseInteger(draft.sets, STRENGTH_LIMITS.sets);
  if (sets === null) invalid.push('sets');
  const reps = parseInteger(draft.reps, STRENGTH_LIMITS.reps);
  if (reps === null) invalid.push('reps');
  const weightKg = weightOf(draft.weight, units, storedKg);
  if (weightKg === null) invalid.push('weight');
  if (invalid.length > 0 || sets === null || reps === null || weightKg === null) return { ok: false, invalid };
  return { ok: true, value: { sets, reps, weightKg } };
}

export function targetDraftOf(item: PlannedExercise, units: Units = 'metric'): TargetDraft {
  return { sets: `${item.sets}`, reps: `${item.reps}`, weight: weightInputText(item.weightKg, units) };
}

export function stepDraftValue(text: string, delta: number, limits: { readonly min: number; readonly max: number }, decimals: number): string {
  const parsed = Number(text.trim().replace(',', '.'));
  const base = Number.isFinite(parsed) && text.trim() !== '' ? parsed : limits.min;
  const next = Math.min(limits.max, Math.max(limits.min, base + delta));
  const factor = 10 ** decimals;
  return `${Math.round(next * factor) / factor}`;
}

export function setVolumeKg(set: { reps: number; weightKg: number }): number {
  return set.reps * set.weightKg;
}

export const ONE_RM_MAX_REPS = 10;

/** Epley (1985): 1RM ≈ weight × (1 + reps / 30). An estimate, not a tested maximum. */
export function epleyOneRepMax(weightKg: number, reps: number): number | null {
  if (!Number.isFinite(weightKg) || !Number.isInteger(reps) || weightKg <= 0 || reps < 1 || reps > ONE_RM_MAX_REPS) return null;
  return reps === 1 ? weightKg : weightKg * (1 + reps / 30);
}

export const ONE_RM_RANGE = 0.1;
export const REPS_LEFT_MIN_RPE = 7;

/** Zourdos et al. 2016: RPE 10 is no reps left, 9 is one, and so on. Below 7 the reps left are too uncertain to count. */
export function repsLeft(rpe: number | null): number | null {
  return rpe === null || rpe < REPS_LEFT_MIN_RPE || rpe > STRENGTH_LIMITS.rpe.max ? null : STRENGTH_LIMITS.rpe.max - rpe;
}

export type SetEffort = { kind: 'unknown' } | { kind: 'failure' } | { kind: 'too-many' } | { kind: 'left'; repsLeft: number; kg: number };

export function setEffort(set: Pick<StrengthSet, 'weightKg' | 'reps' | 'rpe'>): SetEffort {
  if (set.rpe === null) return { kind: 'unknown' };
  const left = repsLeft(set.rpe);
  if (left === 0) return { kind: 'failure' };
  if (left === null || set.reps + left > ONE_RM_MAX_REPS) return { kind: 'too-many' };
  return { kind: 'left', repsLeft: left, kg: set.weightKg * (1 + (set.reps + left) / 30) };
}

export const SESSION_RPE_RANGE = { min: 0, max: 10 } as const satisfies typeof CoreSessionRpeRange;

export const SESSION_LOAD_MAX_S = 21_600;

export interface SessionRpeLoad {
  load: number;
  rpe: number;
  minutes: number;
}

export function sessionRpeLoad(session: StrengthSession): SessionRpeLoad | null {
  if (session.sessionRpe === null || session.endedAt === null) return null;
  const seconds = session.endedAt - session.startedAt;
  const minutes = Math.round(seconds / 60);
  if (seconds > SESSION_LOAD_MAX_S || minutes < 1) return null;
  return { load: session.sessionRpe * minutes, rpe: session.sessionRpe, minutes };
}

export function oneRepMaxSet(sets: readonly StrengthSet[]): StrengthSet | null {
  let best: StrengthSet | null = null;
  for (const set of sets) {
    if (epleyOneRepMax(set.weightKg, set.reps) === null) continue;
    if (best === null || set.weightKg > best.weightKg || (set.weightKg === best.weightKg && set.reps < best.reps)) best = set;
  }
  return best;
}

export function lowerConfidenceOneRm(exerciseKey: string): boolean {
  return exerciseKey.includes('deadlift');
}

export interface SessionTotals {
  sets: number;
  reps: number;
  volumeKg: number;
}

export function sessionTotals(sets: readonly StrengthSet[]): SessionTotals {
  return workingSets(sets).reduce<SessionTotals>(
    (total, set) => ({ sets: total.sets + 1, reps: total.reps + set.reps, volumeKg: total.volumeKg + setVolumeKg(set) }),
    { sets: 0, reps: 0, volumeKg: 0 },
  );
}

export interface TopSet {
  reps: number;
  weightKg: number;
  oneRepMaxKg: number | null;
}

function topSetOf(sets: readonly StrengthSet[]): TopSet | null {
  const estimated = oneRepMaxSet(sets);
  if (estimated !== null) return { reps: estimated.reps, weightKg: estimated.weightKg, oneRepMaxKg: epleyOneRepMax(estimated.weightKg, estimated.reps) };
  let best: TopSet | null = null;
  let bestScore = -1;
  for (const set of sets) {
    const score = set.weightKg > 0 ? set.weightKg * (1 + set.reps / 30) : set.reps;
    if (score > bestScore) {
      bestScore = score;
      best = { reps: set.reps, weightKg: set.weightKg, oneRepMaxKg: null };
    }
  }
  return best;
}

export interface ExerciseVolume {
  exerciseKey: string;
  exerciseName: string;
  muscle: MuscleGroup;
  sets: number;
  reps: number;
  volumeKg: number;
  topSet: TopSet | null;
}

export function exerciseVolumes(sets: readonly StrengthSet[]): ExerciseVolume[] {
  const groups = new Map<string, StrengthSet[]>();
  for (const set of sets) {
    const list = groups.get(set.exerciseKey);
    if (list === undefined) groups.set(set.exerciseKey, [set]);
    else list.push(set);
  }
  return [...groups.values()].map((list) => {
    const first = list[0];
    const totals = sessionTotals(list);
    return {
      exerciseKey: first?.exerciseKey ?? '',
      exerciseName: first?.exerciseName ?? '',
      muscle: first?.muscle ?? 'core',
      sets: totals.sets,
      reps: totals.reps,
      volumeKg: totals.volumeKg,
      topSet: topSetOf(workingSets(list)),
    };
  });
}

export interface MuscleLoad {
  muscle: MuscleGroup;
  sets: number;
  volumeKg: number;
  share: number | null;
  motionSets: number;
}

/**
 * Muscular load: volume load (reps × weight, in kg) summed per primary muscle group, with the
 * set count next to it. No secondary muscles; bodyweight sets (weight 0) add sets but no volume.
 * Warm-up sets are left out; they stay logged.
 * motionSets counts the sets whose wrist motion was readable.
 */
export function muscleLoad(all: readonly StrengthSet[], motionSetIds: ReadonlySet<number> = new Set()): MuscleLoad[] {
  const sets = workingSets(all);
  const total = sets.reduce((sum, set) => sum + setVolumeKg(set), 0);
  const rows: MuscleLoad[] = [];
  for (const muscle of MUSCLE_GROUPS) {
    const own = sets.filter((set) => set.muscle === muscle);
    if (own.length === 0) continue;
    const volumeKg = own.reduce((sum, set) => sum + setVolumeKg(set), 0);
    rows.push({ muscle, sets: own.length, volumeKg, share: total > 0 ? volumeKg / total : null, motionSets: own.filter((set) => motionSetIds.has(set.id)).length });
  }
  return rows.sort((a, b) => b.volumeKg - a.volumeKg || b.sets - a.sets);
}

export function suggestReps(detected: number | null, draftReps: string): number | null {
  if (detected === null || detected < 1) return null;
  return String(detected) === draftReps.trim() ? null : detected;
}

export function durationS(session: Pick<StrengthSession, 'startedAt' | 'endedAt'>, nowS: number): number {
  return Math.max(0, (session.endedAt ?? nowS) - session.startedAt);
}

export interface HeartRateStats {
  avg: number;
  max: number;
  min: number;
  samples: number;
}

export function heartRateStats(points: readonly HeartRatePoint[]): HeartRateStats | null {
  const valid = points.filter((point) => Number.isFinite(point.hr) && point.hr > 0);
  if (valid.length === 0) return null;
  const values = valid.map((point) => point.hr);
  return {
    avg: values.reduce((sum, value) => sum + value, 0) / values.length,
    max: Math.max(...values),
    min: Math.min(...values),
    samples: values.length,
  };
}

export function finishedSessions(sessions: readonly StrengthSession[]): StrengthSession[] {
  return sessions.filter((session) => session.endedAt !== null);
}

export function activeSession(sessions: readonly StrengthSession[]): StrengthSession | null {
  let found: StrengthSession | null = null;
  for (const session of sessions) if (session.endedAt === null) found = session;
  return found;
}

export function newRecords(session: StrengthSession, all: readonly StrengthSession[]): string[] {
  return [...new Set(sessionRecords(session, all).map((record) => record.exerciseKey))];
}

export interface ExerciseEntry {
  sessionId: number;
  day: string;
  sets: StrengthSet[];
  volumeKg: number;
  topSet: TopSet | null;
  oneRepMaxKg: number | null;
  oneRmEffort: SetEffort;
}

export interface ExerciseHistory {
  entries: ExerciseEntry[];
  bestOneRepMax: { kg: number; day: string; effort: SetEffort } | null;
  heaviest: { weightKg: number; reps: number; day: string } | null;
  totalSets: number;
}

export function exerciseHistory(sessions: readonly StrengthSession[], exerciseKey: string): ExerciseHistory {
  const entries: ExerciseEntry[] = [];
  for (const session of finishedSessions(sessions)) {
    const sets = session.sets.filter((set) => set.exerciseKey === exerciseKey);
    if (sets.length === 0) continue;
    const estimated = oneRepMaxSet(workingSets(sets));
    entries.push({
      sessionId: session.id,
      day: session.day,
      sets,
      volumeKg: sessionTotals(sets).volumeKg,
      topSet: topSetOf(workingSets(sets)),
      oneRepMaxKg: estimated === null ? null : epleyOneRepMax(estimated.weightKg, estimated.reps),
      oneRmEffort: estimated === null ? { kind: 'unknown' } : setEffort(estimated),
    });
  }
  entries.reverse();
  let bestOneRepMaxEntry: ExerciseHistory['bestOneRepMax'] = null;
  let heaviest: ExerciseHistory['heaviest'] = null;
  for (const entry of [...entries].reverse()) {
    if (entry.oneRepMaxKg !== null && (bestOneRepMaxEntry === null || entry.oneRepMaxKg > bestOneRepMaxEntry.kg)) {
      bestOneRepMaxEntry = { kg: entry.oneRepMaxKg, day: entry.day, effort: entry.oneRmEffort };
    }
    for (const set of workingSets(entry.sets)) {
      if (heaviest === null || set.weightKg > heaviest.weightKg) heaviest = { weightKg: set.weightKg, reps: set.reps, day: entry.day };
    }
  }
  return { entries, bestOneRepMax: bestOneRepMaxEntry, heaviest, totalSets: entries.reduce((sum, entry) => sum + workingSets(entry.sets).length, 0) };
}

export function exercisesUsed(sessions: readonly StrengthSession[]): Array<{ key: string; name: string; muscle: MuscleGroup }> {
  const seen = new Map<string, { key: string; name: string; muscle: MuscleGroup }>();
  for (const session of finishedSessions(sessions)) {
    for (const set of session.sets) seen.set(set.exerciseKey, { key: set.exerciseKey, name: set.exerciseName, muscle: set.muscle });
  }
  return [...seen.values()];
}

export interface WeekStat {
  weekStart: string;
  sessions: number;
  sets: number;
  volumeKg: number;
  byMuscle: Array<{ muscle: MuscleGroup; volumeKg: number; sets: number }>;
}

export function weeklyStats(sessions: readonly StrengthSession[], today: string, weeks: number): WeekStat[] {
  const current = weekStart(today);
  const result: WeekStat[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const start = addDays(current, -7 * i);
    const end = addDays(start, 6);
    const inWeek = finishedSessions(sessions).filter((session) => session.day >= start && session.day <= end);
    const sets = inWeek.flatMap((session) => session.sets);
    result.push({
      weekStart: start,
      sessions: inWeek.length,
      sets: sets.length,
      volumeKg: sessionTotals(sets).volumeKg,
      byMuscle: muscleLoad(sets).map((row) => ({ muscle: row.muscle, volumeKg: row.volumeKg, sets: row.sets })),
    });
  }
  return result;
}

export function sessionsThisWeek(sessions: readonly StrengthSession[], today: string): number {
  const start = weekStart(today);
  const end = addDays(start, 6);
  return finishedSessions(sessions).filter((session) => session.day >= start && session.day <= end).length;
}

export function strengthWeek(sessions: readonly StrengthSession[], anyDayInWeek: string): { dots: boolean[]; count: number } {
  const start = weekStart(anyDayInWeek);
  const days = Array.from({ length: 7 }, (_, index) => addDays(start, index));
  const end = addDays(start, 6);
  const inWeek = finishedSessions(sessions).filter((session) => session.day >= start && session.day <= end);
  return { dots: days.map((day) => inWeek.some((session) => session.day === day)), count: inWeek.length };
}

export function suggestedWeightKg(exercise: Pick<SessionExercise, 'exerciseKey' | 'weightKg'>, sets: readonly StrengthSet[]): number {
  const last = [...sets].reverse().find((set) => set.exerciseKey === exercise.exerciseKey);
  return (last ?? exercise).weightKg;
}

export function suggestSet(exercise: Pick<SessionExercise, 'exerciseKey' | 'reps' | 'weightKg'>, sets: readonly StrengthSet[], units: Units = 'metric'): SetDraft {
  const last = [...sets].reverse().find((set) => set.exerciseKey === exercise.exerciseKey);
  const source = last ?? exercise;
  return { reps: `${source.reps}`, weight: weightInputText(source.weightKg, units), rpe: '' };
}

export function setsDone(exercise: Pick<SessionExercise, 'exerciseKey'>, sets: readonly StrengthSet[]): number {
  return sets.filter((set) => set.exerciseKey === exercise.exerciseKey).length;
}

export const REST_OPTIONS_S = [60, 90, 120, 180] as const;
export type RestSeconds = (typeof REST_OPTIONS_S)[number];

export function restRemainingS(startedAtMs: number, restS: number, nowMs: number): number {
  return Math.max(0, Math.ceil(restS - (nowMs - startedAtMs) / 1000));
}

export function formatClockTimer(totalS: number): string {
  const seconds = Math.max(0, Math.floor(totalS));
  const pad = (n: number): string => n.toString().padStart(2, '0');
  const hours = Math.floor(seconds / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds % 60)}` : `${minutes}:${pad(seconds % 60)}`;
}

function sameWeight(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.005;
}

export interface DatedSet {
  reps: number;
  weightKg: number;
  day: string;
}

export interface BestSet extends DatedSet {
  oneRepMaxKg: number | null;
}

export function bestSet(history: ExerciseHistory): BestSet | null {
  let best: BestSet | null = null;
  for (const entry of [...history.entries].reverse()) {
    const working = workingSets(entry.sets);
    const estimated = oneRepMaxSet(working);
    for (const set of working) {
      const oneRepMaxKg = set === estimated ? epleyOneRepMax(set.weightKg, set.reps) : null;
      const candidate: BestSet = { reps: set.reps, weightKg: set.weightKg, day: entry.day, oneRepMaxKg };
      if (best === null || betterSet(candidate, best)) best = candidate;
    }
  }
  return best;
}

function betterSet(a: BestSet, b: BestSet): boolean {
  if (a.oneRepMaxKg !== null || b.oneRepMaxKg !== null) return (a.oneRepMaxKg ?? -1) > (b.oneRepMaxKg ?? -1);
  if (!sameWeight(a.weightKg, b.weightKg)) return a.weightKg > b.weightKg;
  return a.reps > b.reps;
}

export interface ExerciseRecords {
  heaviest: DatedSet | null;
  mostReps: DatedSet | null;
  bestVolume: { volumeKg: number; day: string } | null;
}

function usualWeight(sets: readonly StrengthSet[]): number | null {
  const counts: Array<{ weightKg: number; count: number }> = [];
  for (const set of sets) {
    const found = counts.find((entry) => sameWeight(entry.weightKg, set.weightKg));
    if (found === undefined) counts.push({ weightKg: set.weightKg, count: 1 });
    else found.count += 1;
  }
  let best: { weightKg: number; count: number } | null = null;
  for (const entry of counts) {
    if (best === null || entry.count > best.count || (entry.count === best.count && entry.weightKg > best.weightKg)) best = entry;
  }
  return best === null ? null : best.weightKg;
}

export function exerciseRecords(history: ExerciseHistory): ExerciseRecords {
  const chronological = [...history.entries].reverse();
  const all = chronological.flatMap((entry) => workingSets(entry.sets));
  const usual = usualWeight(all);
  let heaviest: DatedSet | null = null;
  let mostReps: DatedSet | null = null;
  let bestVolume: ExerciseRecords['bestVolume'] = null;
  for (const entry of chronological) {
    for (const set of workingSets(entry.sets)) {
      if (set.weightKg > 0 && (heaviest === null || set.weightKg > heaviest.weightKg + 0.004 || (sameWeight(set.weightKg, heaviest.weightKg) && set.reps > heaviest.reps))) {
        heaviest = { weightKg: set.weightKg, reps: set.reps, day: entry.day };
      }
      if (usual !== null && sameWeight(set.weightKg, usual) && (mostReps === null || set.reps > mostReps.reps)) {
        mostReps = { weightKg: usual, reps: set.reps, day: entry.day };
      }
    }
    if (entry.volumeKg > 0 && (bestVolume === null || entry.volumeKg > bestVolume.volumeKg)) bestVolume = { volumeKg: entry.volumeKg, day: entry.day };
  }
  return { heaviest, mostReps, bestVolume };
}

interface RecordBase {
  exerciseKey: string;
  exerciseName: string;
}

export type SessionRecord =
  | (RecordBase & { kind: 'heaviest'; weightKg: number; reps: number })
  | (RecordBase & { kind: 'reps'; weightKg: number; reps: number })
  | (RecordBase & { kind: 'volume'; volumeKg: number });

function mostRepsAt(sets: readonly StrengthSet[], weightKg: number): number | null {
  let best: number | null = null;
  for (const set of sets) if (sameWeight(set.weightKg, weightKg) && (best === null || set.reps > best)) best = set.reps;
  return best;
}

export function sessionRecords(session: StrengthSession, all: readonly StrengthSession[]): SessionRecord[] {
  const earlier = finishedSessions(all).filter((other) => other.id !== session.id && other.startedAt < session.startedAt);
  const records: SessionRecord[] = [];
  for (const exercise of exerciseVolumes(session.sets)) {
    const key = exercise.exerciseKey;
    const before = earlier.map((other) => workingSets(other.sets).filter((set) => set.exerciseKey === key)).filter((sets) => sets.length > 0);
    const now = workingSets(session.sets).filter((set) => set.exerciseKey === key);
    if (before.length === 0 || now.length === 0) continue;
    const base: RecordBase = { exerciseKey: key, exerciseName: exercise.exerciseName };
    const previous = before.flat();
    const heaviestNow = Math.max(...now.map((set) => set.weightKg));
    const heaviestBefore = Math.max(...previous.map((set) => set.weightKg));
    if (heaviestNow > 0 && heaviestNow > heaviestBefore + 0.004) {
      records.push({ ...base, kind: 'heaviest', weightKg: heaviestNow, reps: mostRepsAt(now, heaviestNow) ?? 0 });
    }
    let repsRecord: { weightKg: number; reps: number } | null = null;
    for (const set of now) {
      const earlierBest = mostRepsAt(previous, set.weightKg);
      if (earlierBest === null || set.reps <= earlierBest) continue;
      if (repsRecord === null || set.weightKg > repsRecord.weightKg || (sameWeight(set.weightKg, repsRecord.weightKg) && set.reps > repsRecord.reps)) {
        repsRecord = { weightKg: set.weightKg, reps: set.reps };
      }
    }
    if (repsRecord !== null) records.push({ ...base, kind: 'reps', ...repsRecord });
    const bestVolumeBefore = Math.max(...before.map((sets) => sessionTotals(sets).volumeKg));
    if (exercise.volumeKg > 0 && exercise.volumeKg > bestVolumeBefore) records.push({ ...base, kind: 'volume', volumeKg: exercise.volumeKg });
  }
  return records;
}

export const LOAD_BUCKET_S = 1;

export interface SessionLoad {
  value: number | null;
  reason: string | null;
}

export function sessionLoad(points: readonly HeartRatePoint[], window: { start: number; end: number }, ref: LoadReference): SessionLoad {
  if (!(window.end > window.start)) return { value: null, reason: 'no-data' };
  const hr: HrPoint[] = points.filter((point) => point.t >= window.start && point.t < window.end).map((point) => ({ t: point.t, hr: point.hr }));
  const load = activityMetrics(hr, window, [], ref.rest, ref.max, undefined, ref.zoneFloors ?? null, loadModelFor(ref.loadAlgo)).load;
  return load.ok ? { value: load.value, reason: null } : { value: null, reason: load.reason };
}

const MIN_TRAINED = 0.15;

export function muscleIntensity(rows: readonly MuscleLoad[]): Partial<Record<MuscleGroup, number>> {
  const topVolume = Math.max(0, ...rows.map((row) => row.volumeKg));
  const topSets = Math.max(0, ...rows.map((row) => row.sets));
  const out: Partial<Record<MuscleGroup, number>> = {};
  for (const row of rows) {
    if (row.sets <= 0) continue;
    const share = topVolume > 0 ? row.volumeKg / topVolume : topSets > 0 ? row.sets / topSets : 0;
    out[row.muscle] = Math.min(1, Math.max(MIN_TRAINED, share));
  }
  return out;
}

const TEMPLATE_HISTORY = 5;

export function templateMinutes(templateId: number, sessions: readonly StrengthSession[]): number | null {
  const durations = finishedSessions(sessions)
    .filter((session) => session.templateId === templateId)
    .slice(-TEMPLATE_HISTORY)
    .map((session) => durationS(session, session.startedAt) / 60)
    .filter((minutes) => minutes >= 1)
    .sort((a, b) => a - b);
  if (durations.length === 0) return null;
  const middle = Math.floor(durations.length / 2);
  const median = durations.length % 2 === 1 ? (durations[middle] ?? 0) : ((durations[middle - 1] ?? 0) + (durations[middle] ?? 0)) / 2;
  return Math.max(5, Math.round(median / 5) * 5);
}

export function percentChange(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

const BIG_VOLUME = 10_000;

export interface VolumeMeasure {
  value: string;
  scale: 'one' | 'thousand';
}

export function formatVolume(kg: number, units: Units, language: Language): VolumeMeasure {
  const value = weightIn(kg, units);
  if (value < BIG_VOLUME) return { value: formatNumber(value, 0, language), scale: 'one' };
  const thousands = value / 1000;
  return { value: formatNumber(thousands, thousands < 100 ? 1 : 0, language), scale: 'thousand' };
}
