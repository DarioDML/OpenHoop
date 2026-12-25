import type { DayRecord, FlowLevel, ImportedBodyMeasurement, PeriodInput, SleepPeriodRecord, StageEpochRow } from '@openhoop/core';
import { isOneOf } from '@openhoop/protocol/guards';
import type {
  ActiveCaloriesBurnedRecord,
  DeviceType,
  ExerciseSessionRecord,
  HealthConnectRecord,
  HeartRateRecord,
  HeartRateVariabilityRmssdRecord,
  Metadata,
  OxygenSaturationRecord,
  Permission,
  RecordingMethod,
  RecordType,
  RespiratoryRateRecord,
  RestingHeartRateRecord,
  SkinTemperatureRecord,
  SleepSessionRecord,
  StepsRecord,
} from 'react-native-health-connect';

import { STAGE_EPOCH_S } from '@openhoop/analytics';

import { unixToIsoDate } from './dates';

export const HC_EXPORT_TYPES = [
  'heartRate',
  'restingHeartRate',
  'hrv',
  'sleep',
  'exercise',
  'spo2',
  'respiratoryRate',
  'skinTemperature',
  'activeCalories',
  'stepsExport',
] as const;
export type HcExportType = (typeof HC_EXPORT_TYPES)[number];

export const HC_IMPORT_TYPES = ['weight', 'bodyFat', 'steps', 'exerciseImport', 'leanBodyMass', 'menstruation'] as const;
export type HcImportType = (typeof HC_IMPORT_TYPES)[number];

export type HcDataType = HcExportType | HcImportType;

export function isExportType(type: HcDataType): type is HcExportType {
  return isOneOf(HC_EXPORT_TYPES, type);
}

export const HC_RECORD_TYPES: Readonly<Record<HcDataType, RecordType>> = {
  heartRate: 'HeartRate',
  restingHeartRate: 'RestingHeartRate',
  hrv: 'HeartRateVariabilityRmssd',
  sleep: 'SleepSession',
  exercise: 'ExerciseSession',
  spo2: 'OxygenSaturation',
  respiratoryRate: 'RespiratoryRate',
  skinTemperature: 'SkinTemperature',
  activeCalories: 'ActiveCaloriesBurned',
  stepsExport: 'Steps',
  weight: 'Weight',
  bodyFat: 'BodyFat',
  steps: 'Steps',
  exerciseImport: 'ExerciseSession',
  leanBodyMass: 'LeanBodyMass',
  menstruation: 'MenstruationFlow',
};

export const HC_CHANGE_LOG_TYPES = ['exerciseImport', 'menstruation'] as const satisfies readonly HcImportType[];
export type HcChangeLogType = (typeof HC_CHANGE_LOG_TYPES)[number];

export interface HcPreferences {
  export: Record<HcExportType, boolean>;
  import: Record<HcImportType, boolean>;
}

export interface HeartRateMinute {
  t: number;
  hr: number;
}

export function permissionKey(permission: Permission): string {
  return `${permission.accessType}:${permission.recordType}`;
}

export function permissionFor(type: HcDataType): Permission {
  const accessType = isExportType(type) ? 'write' : 'read';
  return { accessType, recordType: HC_RECORD_TYPES[type] };
}

export function wantedPermissions(prefs: HcPreferences): Permission[] {
  const types: HcDataType[] = [
    ...HC_EXPORT_TYPES.filter((type) => prefs.export[type]),
    ...HC_IMPORT_TYPES.filter((type) => prefs.import[type]),
  ];
  return types.map(permissionFor);
}

const DEVICE_FITNESS_BAND: DeviceType = 6;
const RECORDED_ACTIVELY: RecordingMethod = 1;
const RECORDED_AUTOMATICALLY: RecordingMethod = 2;
const RECORDED_MANUALLY: RecordingMethod = 3;
const HOUR_S = 3_600;

export const EXERCISE_TYPE_OTHER = 0;
const EXERCISE_TYPES: Readonly<Record<string, number>> = {
  running: 56,
  walking: 79,
  cycling: 8,
  strength: 70,
  yoga: 83,
  hiit: 36,
  football: 64,
  pilates: 48,
  hiking: 37,
};

export function exerciseName(type: number): string {
  return Object.entries(EXERCISE_TYPES).find(([, value]) => value === type)?.[0] ?? 'other';
}

export function isoTime(unixS: number): string {
  return new Date(unixS * 1000).toISOString();
}

export function clientRecordId(kind: string, unixS: number): string {
  return `openhoop.${kind}.${Math.round(unixS)}`;
}

function metadata(kind: string, unixS: number, version: number, recordingMethod: RecordingMethod = RECORDED_AUTOMATICALLY): Metadata {
  return {
    clientRecordId: clientRecordId(kind, unixS),
    clientRecordVersion: version,
    recordingMethod,
    device: { type: DEVICE_FITNESS_BAND },
  };
}

function inRange(value: number | null, min: number, max: number): value is number {
  return value !== null && Number.isFinite(value) && value >= min && value <= max;
}

export function mainSleep(day: DayRecord): SleepPeriodRecord | null {
  let best: SleepPeriodRecord | null = null;
  for (const period of day.sleep.periods) {
    if (period.nap) continue;
    if (best === null || period.asleepS > best.asleepS) best = period;
  }
  return best;
}

export interface ExportWindow {
  fromS: number;
  nowS: number;
  version: number;
}

function nightTime(day: DayRecord, window: ExportWindow): number | null {
  const sleep = mainSleep(day);
  if (sleep === null) return null;
  return sleep.offset >= window.fromS && sleep.offset <= window.nowS ? sleep.offset : null;
}

export function restingHeartRateRecords(days: readonly DayRecord[], window: ExportWindow): RestingHeartRateRecord[] {
  const out: RestingHeartRateRecord[] = [];
  for (const day of days) {
    const time = nightTime(day, window);
    const bpm = day.restingHr.value === null ? null : Math.round(day.restingHr.value);
    if (time === null || !inRange(bpm, 1, 300)) continue;
    out.push({ recordType: 'RestingHeartRate', time: isoTime(time), beatsPerMinute: bpm, metadata: metadata('rhr', time, window.version) });
  }
  return out;
}

export function hrvRecords(days: readonly DayRecord[], window: ExportWindow): HeartRateVariabilityRmssdRecord[] {
  const out: HeartRateVariabilityRmssdRecord[] = [];
  for (const day of days) {
    const time = nightTime(day, window);
    const ms = day.hrv.value;
    if (time === null || !inRange(ms, 1, 200)) continue;
    out.push({
      recordType: 'HeartRateVariabilityRmssd',
      time: isoTime(time),
      heartRateVariabilityMillis: ms,
      metadata: metadata('hrv', time, window.version),
    });
  }
  return out;
}

export function spo2Records(days: readonly DayRecord[], window: ExportWindow): OxygenSaturationRecord[] {
  const out: OxygenSaturationRecord[] = [];
  for (const day of days) {
    const time = nightTime(day, window);
    const percentage = day.spo2.value;
    if (time === null || !inRange(percentage, 0, 100)) continue;
    out.push({ recordType: 'OxygenSaturation', time: isoTime(time), percentage, metadata: metadata('spo2', time, window.version) });
  }
  return out;
}

export function respiratoryRateRecords(days: readonly DayRecord[], window: ExportWindow): RespiratoryRateRecord[] {
  const out: RespiratoryRateRecord[] = [];
  for (const day of days) {
    const time = nightTime(day, window);
    const rate = day.respiratoryRate.value;
    if (time === null || !inRange(rate, 1, 100)) continue;
    out.push({ recordType: 'RespiratoryRate', time: isoTime(time), rate, metadata: metadata('resp', time, window.version) });
  }
  return out;
}

export function skinTemperatureRecords(days: readonly DayRecord[], window: ExportWindow): SkinTemperatureRecord[] {
  const out: SkinTemperatureRecord[] = [];
  for (const day of days) {
    const sleep = mainSleep(day);
    const delta = day.skinTempDeviationC.value;
    if (sleep === null || sleep.offset <= window.fromS || sleep.offset > window.nowS || !inRange(delta, -30, 30)) continue;
    const absolute = day.skinTempC.value;
    const baseline = absolute === null ? null : absolute - delta;
    out.push({
      recordType: 'SkinTemperature',
      startTime: isoTime(sleep.onset),
      endTime: isoTime(sleep.offset),
      ...(inRange(baseline, 0, 100) ? { baseline: { value: baseline, unit: 'celsius' as const } } : {}),
      deltas: [{ time: isoTime(sleep.onset), delta: { value: delta, unit: 'celsius' } }],
      measurementLocation: 3,
      metadata: metadata('skin', sleep.onset, window.version),
    });
  }
  return out;
}

type SleepStage = NonNullable<SleepSessionRecord['stages']>[number];

export const HC_SLEEP_STAGE = { wake: 1, light: 4, deep: 5, rem: 6 } as const satisfies Readonly<Record<StageEpochRow['stage'], number>>;

export function sleepStagesFor(epochs: readonly StageEpochRow[], onset: number, offset: number): SleepStage[] {
  const out: SleepStage[] = [];
  let current: { start: number; end: number; stage: number } | null = null;
  const sorted = epochs.filter((e) => e.t >= onset && e.t < offset).sort((a, b) => a.t - b.t);
  for (const epoch of sorted) {
    const stage = HC_SLEEP_STAGE[epoch.stage];
    const end = Math.min(epoch.t + STAGE_EPOCH_S, offset);
    if (current !== null && current.stage === stage && current.end === epoch.t) {
      current.end = end;
      continue;
    }
    if (current !== null && epoch.t < current.end) continue;
    if (current !== null) out.push({ startTime: isoTime(current.start), endTime: isoTime(current.end), stage: current.stage });
    current = { start: epoch.t, end, stage };
  }
  if (current !== null) out.push({ startTime: isoTime(current.start), endTime: isoTime(current.end), stage: current.stage });
  return out;
}

function stagesShown(day: DayRecord, period: SleepPeriodRecord): boolean {
  const stages = day.sleep.stages;
  return stages !== undefined && stages.reason === null && stages.totals !== null && mainSleep(day)?.onset === period.onset;
}

export function sleepSessionRecords(days: readonly DayRecord[], window: ExportWindow, stageEpochs: readonly StageEpochRow[] | null = null): SleepSessionRecord[] {
  const out: SleepSessionRecord[] = [];
  const seen = new Set<number>();
  for (const day of days) {
    for (const period of day.sleep.periods) {
      if (period.offset <= window.fromS || period.offset > window.nowS || period.offset <= period.onset || seen.has(period.onset)) continue;
      seen.add(period.onset);
      const stages = stageEpochs !== null && stagesShown(day, period) ? sleepStagesFor(stageEpochs, period.onset, period.offset) : [];
      out.push({
        recordType: 'SleepSession',
        startTime: isoTime(period.onset),
        endTime: isoTime(period.offset),
        ...(stages.length > 0 ? { stages } : {}),
        metadata: metadata('sleep', period.onset, window.version, period.source === 'detected' ? RECORDED_AUTOMATICALLY : RECORDED_MANUALLY),
      });
    }
  }
  return out;
}

const MAX_DAY_ACTIVE_KCAL = 10_000;

export function activeCaloriesRecords(days: readonly DayRecord[], activeKcal: (day: DayRecord) => number | null, window: ExportWindow): ActiveCaloriesBurnedRecord[] {
  const out: ActiveCaloriesBurnedRecord[] = [];
  const seen = new Set<number>();
  for (const day of days) {
    const end = Math.min(day.end, window.nowS);
    if (day.start < window.fromS || end <= day.start || seen.has(day.start)) continue;
    const kcal = activeKcal(day);
    if (!inRange(kcal, 0, MAX_DAY_ACTIVE_KCAL)) continue;
    seen.add(day.start);
    out.push({
      recordType: 'ActiveCaloriesBurned',
      startTime: isoTime(day.start),
      endTime: isoTime(end),
      energy: { value: Math.round(kcal), unit: 'kilocalories' },
      metadata: metadata('kcal', day.start, window.version),
    });
  }
  return out;
}

const MAX_HOUR_STEPS = 50_000;

export function stepsRecords(days: readonly DayRecord[], window: ExportWindow): StepsRecord[] {
  const byHour = new Map<number, number>();
  for (const day of days) {
    const hours: unknown = day.stepsByHour;
    if (!Array.isArray(hours)) continue;
    const entries: readonly unknown[] = hours;
    for (const entry of entries) {
      if (!isObject(entry)) continue;
      const t = finite(entry.t);
      const steps = finite(entry.steps);
      if (t === null || !Number.isInteger(t) || steps === null) continue;
      if (t < window.fromS || t >= window.nowS || byHour.has(t)) continue;
      const count = Math.round(steps);
      if (!inRange(count, 1, MAX_HOUR_STEPS)) continue;
      byHour.set(t, count);
    }
  }
  const sorted = [...byHour.entries()].sort((a, b) => a[0] - b[0]);
  return sorted.map(([t, count], i) => ({
    recordType: 'Steps',
    startTime: isoTime(t),
    endTime: isoTime(Math.min(t + HOUR_S, sorted[i + 1]?.[0] ?? t + HOUR_S, window.nowS)),
    count,
    metadata: metadata('steps', t, window.version),
  }));
}

export type HcExerciseKind = 'detected' | 'edited' | 'manual' | 'live';

export interface HcExercise {
  kind: HcExerciseKind;
  id: number | null;
  detectedStart: number | null;
  type: string | null;
  label: string | null;
  start: number;
  end: number;
}

export function exerciseType(exercise: Pick<HcExercise, 'type' | 'label'>): number {
  const name = exercise.type ?? exercise.label;
  if (name === null) return EXERCISE_TYPE_OTHER;
  return EXERCISE_TYPES[name] ?? EXERCISE_TYPE_OTHER;
}

const EXERCISE_METHOD: Readonly<Record<HcExerciseKind, RecordingMethod>> = {
  detected: RECORDED_AUTOMATICALLY,
  edited: RECORDED_AUTOMATICALLY,
  manual: RECORDED_MANUALLY,
  live: RECORDED_ACTIVELY,
};

function exerciseKey(exercise: HcExercise): { kind: string; at: number } | null {
  if (exercise.detectedStart !== null && (exercise.kind === 'detected' || exercise.kind === 'edited')) return { kind: 'exercise', at: exercise.detectedStart };
  if (exercise.id !== null) return { kind: 'activity', at: exercise.id };
  return null;
}

export function exerciseSessionRecords(exercises: readonly HcExercise[], window: ExportWindow): ExerciseSessionRecord[] {
  const out: ExerciseSessionRecord[] = [];
  const seen = new Set<string>();
  for (const exercise of exercises) {
    const key = exerciseKey(exercise);
    if (key === null || exercise.end <= window.fromS || exercise.end > window.nowS || exercise.end <= exercise.start) continue;
    const id = clientRecordId(key.kind, key.at);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      recordType: 'ExerciseSession',
      startTime: isoTime(exercise.start),
      endTime: isoTime(exercise.end),
      exerciseType: exerciseType(exercise),
      metadata: metadata(key.kind, key.at, window.version, EXERCISE_METHOD[exercise.kind]),
    });
  }
  return out;
}

export function heartRateRecords(minutes: readonly HeartRateMinute[], window: ExportWindow): HeartRateRecord[] {
  const hours = new Map<number, HeartRateMinute[]>();
  for (const point of minutes) {
    if (point.t < window.fromS || point.t >= window.nowS) continue;
    const bpm = Math.round(point.hr);
    if (!inRange(bpm, 1, 300)) continue;
    const hour = Math.floor(point.t / HOUR_S) * HOUR_S;
    const list = hours.get(hour) ?? [];
    list.push({ t: point.t, hr: bpm });
    hours.set(hour, list);
  }
  return [...hours.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([hour, points]) => {
      const sorted = [...points].sort((a, b) => a.t - b.t);
      const last = sorted[sorted.length - 1]?.t ?? hour;
      return {
        recordType: 'HeartRate',
        startTime: isoTime(hour),
        endTime: isoTime(last + 1),
        samples: sorted.map((p) => ({ time: isoTime(p.t), beatsPerMinute: p.hr })),
        metadata: metadata('hr', hour, window.version),
      };
    });
}

export interface ExportSource {
  days: readonly DayRecord[];
  exercises: readonly HcExercise[];
  minutes: readonly HeartRateMinute[];
  stageEpochs?: readonly StageEpochRow[] | null;
  activeKcal?: (day: DayRecord) => number | null;
}

export function exportRecords(type: HcExportType, source: ExportSource, window: ExportWindow): HealthConnectRecord[] {
  const { days } = source;
  switch (type) {
    case 'heartRate':
      return heartRateRecords(source.minutes, window);
    case 'restingHeartRate':
      return restingHeartRateRecords(days, window);
    case 'hrv':
      return hrvRecords(days, window);
    case 'sleep':
      return sleepSessionRecords(days, window, source.stageEpochs ?? null);
    case 'exercise':
      return exerciseSessionRecords(source.exercises, window);
    case 'spo2':
      return spo2Records(days, window);
    case 'respiratoryRate':
      return respiratoryRateRecords(days, window);
    case 'skinTemperature':
      return skinTemperatureRecords(days, window);
    case 'activeCalories':
      return source.activeKcal === undefined ? [] : activeCaloriesRecords(days, source.activeKcal, window);
    case 'stepsExport':
      return stepsRecords(days, window);
  }
}

export function lastHeartRateHour(records: readonly HeartRateRecord[]): number | null {
  const last = records[records.length - 1];
  if (last === undefined) return null;
  return Math.floor(Date.parse(last.startTime) / 1000);
}

interface Reading {
  id: string;
  origin: string | null;
  t: number;
  tzOffsetS: number | null;
}

interface WeightReading extends Reading {
  kg: number;
}

interface FatReading extends Reading {
  pct: number;
}

interface LeanMassReading extends Reading {
  kg: number;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readingBase(value: unknown): Reading | null {
  if (!isObject(value) || !isObject(value.metadata)) return null;
  const { id, dataOrigin } = value.metadata;
  if (typeof id !== 'string' || id === '' || id.length > 200) return null;
  if (typeof value.time !== 'string') return null;
  const ms = Date.parse(value.time);
  if (!Number.isFinite(ms)) return null;
  const offset = isObject(value.zoneOffset) ? finite(value.zoneOffset.totalSeconds) : null;
  const origin = typeof dataOrigin === 'string' && dataOrigin !== '' ? dataOrigin.slice(0, 200) : null;
  return { id, origin, t: Math.floor(ms / 1000), tzOffsetS: offset !== null && Math.abs(offset) <= 18 * HOUR_S ? offset : null };
}

export function parseWeightReading(value: unknown): WeightReading | null {
  const base = readingBase(value);
  if (base === null || !isObject(value) || !isObject(value.weight)) return null;
  const kg = finite(value.weight.inKilograms);
  return kg === null ? null : { ...base, kg };
}

export function parseBodyFatReading(value: unknown): FatReading | null {
  const base = readingBase(value);
  if (base === null || !isObject(value)) return null;
  const pct = finite(value.percentage);
  return pct === null ? null : { ...base, pct };
}

export function parseLeanBodyMassReading(value: unknown): LeanMassReading | null {
  const base = readingBase(value);
  if (base === null || !isObject(value) || !isObject(value.mass)) return null;
  const kg = finite(value.mass.inKilograms);
  return kg === null ? null : { ...base, kg };
}

export interface BodyImportPlan {
  entries: ImportedBodyMeasurement[];
  weightsRead: number;
  bodyFatRead: number;
  bodyFatUnmatched: number;
  leanMassRead: number;
  leanMassUnmatched: number;
}

const ROUND_KG = 100;
const ROUND_PCT = 10;
const BODY_FAT_MIN_PCT = 2;
const BODY_FAT_MAX_PCT = 70;
const LEAN_MASS_MIN_KG = 10;

function matchToWeights<R extends Reading>(readings: readonly R[], weights: readonly WeightReading[], dayOf: (reading: Reading) => string): { byWeight: Map<string, R>; unmatched: number } {
  const byWeight = new Map<string, R>();
  let unmatched = 0;
  for (const reading of readings) {
    const day = dayOf(reading);
    let best: WeightReading | null = null;
    for (const weight of weights) {
      if (weight.origin !== reading.origin || dayOf(weight) !== day) continue;
      if (best === null || Math.abs(weight.t - reading.t) < Math.abs(best.t - reading.t)) best = weight;
    }
    if (best === null) {
      unmatched++;
      continue;
    }
    const current = byWeight.get(best.id);
    if (current === undefined || Math.abs(reading.t - best.t) < Math.abs(current.t - best.t)) byWeight.set(best.id, reading);
  }
  return { byWeight, unmatched };
}

export function planBodyImport(
  weights: readonly unknown[],
  fats: readonly unknown[],
  ownPackage: string,
  tzOffsetAt: (unixS: number) => number,
  leanMasses: readonly unknown[] = [],
): BodyImportPlan {
  const isForeign = (reading: Reading): boolean => reading.origin !== ownPackage;
  const dayOf = (reading: Reading): string => unixToIsoDate(reading.t, reading.tzOffsetS ?? tzOffsetAt(reading.t));
  const parsedWeights = weights.map(parseWeightReading).filter((r): r is WeightReading => r !== null && isForeign(r));
  const parsedFats = fats
    .map(parseBodyFatReading)
    .filter((r): r is FatReading => r !== null && isForeign(r) && r.pct >= BODY_FAT_MIN_PCT && r.pct <= BODY_FAT_MAX_PCT);
  const parsedLean = leanMasses.map(parseLeanBodyMassReading).filter((r): r is LeanMassReading => r !== null && isForeign(r) && r.kg >= LEAN_MASS_MIN_KG);
  const fat = matchToWeights(parsedFats, parsedWeights, dayOf);
  const lean = matchToWeights(parsedLean, parsedWeights, dayOf);
  let leanUnmatched = lean.unmatched;
  const entries = parsedWeights
    .sort((a, b) => a.t - b.t)
    .map((weight) => {
      const fatReading = fat.byWeight.get(weight.id);
      const leanReading = lean.byWeight.get(weight.id);
      const leanFits = leanReading !== undefined && leanReading.kg < weight.kg;
      if (leanReading !== undefined && !leanFits) leanUnmatched++;
      return {
        day: dayOf(weight),
        weightKg: Math.round(weight.kg * ROUND_KG) / ROUND_KG,
        bodyFatPct: fatReading === undefined ? null : Math.round(fatReading.pct * ROUND_PCT) / ROUND_PCT,
        ...(leanFits ? { leanMassKg: Math.round(leanReading.kg * ROUND_KG) / ROUND_KG } : {}),
        externalId: weight.id,
        origin: weight.origin,
      };
    });
  return {
    entries,
    weightsRead: parsedWeights.length,
    bodyFatRead: parsedFats.length,
    bodyFatUnmatched: fat.unmatched,
    leanMassRead: parsedLean.length,
    leanMassUnmatched: leanUnmatched,
  };
}

export interface HcImportedExercise {
  externalId: string;
  origin: string | null;
  start: number;
  end: number;
  type: string;
}

export const MAX_IMPORTED_EXERCISE_S = 24 * HOUR_S;
export const EXERCISE_OVERLAP_SHARE = 0.5;

export function parseExerciseSession(value: unknown): HcImportedExercise | null {
  if (!isObject(value) || !isObject(value.metadata)) return null;
  const { id, dataOrigin } = value.metadata;
  if (typeof id !== 'string' || id === '' || id.length > 200) return null;
  if (typeof value.startTime !== 'string' || typeof value.endTime !== 'string') return null;
  const startMs = Date.parse(value.startTime);
  const endMs = Date.parse(value.endTime);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;
  const start = Math.floor(startMs / 1000);
  const end = Math.floor(endMs / 1000);
  if (end <= start || end - start > MAX_IMPORTED_EXERCISE_S) return null;
  const kind = finite(value.exerciseType);
  return {
    externalId: id,
    origin: typeof dataOrigin === 'string' && dataOrigin !== '' ? dataOrigin.slice(0, 200) : null,
    start,
    end,
    type: kind === null ? 'other' : exerciseName(kind),
  };
}

export function overlapShare(a: { start: number; end: number }, b: { start: number; end: number }): number {
  const shorter = Math.min(a.end - a.start, b.end - b.start);
  if (shorter <= 0) return 0;
  return Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start)) / shorter;
}

export interface ExerciseImportPlan {
  add: HcImportedExercise[];
  duplicates: string[];
}

export function planExerciseImport(
  records: readonly unknown[],
  ownPackage: string,
  local: readonly { start: number; end: number }[],
  seen: ReadonlySet<string>,
): ExerciseImportPlan {
  const add: HcImportedExercise[] = [];
  const duplicates: string[] = [];
  const taken = new Set(seen);
  for (const record of records) {
    const parsed = parseExerciseSession(record);
    if (parsed === null || parsed.origin === ownPackage || taken.has(parsed.externalId)) continue;
    taken.add(parsed.externalId);
    const overlaps = [...local, ...add].some((other) => overlapShare(parsed, other) >= EXERCISE_OVERLAP_SHARE);
    if (overlaps) duplicates.push(parsed.externalId);
    else add.push(parsed);
  }
  return { add: add.sort((a, b) => a.start - b.start), duplicates };
}

interface FlowReading extends Reading {
  flow: number;
}

const HC_FLOW_UNKNOWN = 0;
const HC_FLOW_MAX = 3;
const UNKNOWN_FLOW_AS: FlowLevel = 2;
export const MAX_IMPORTED_PERIOD_DAYS = 14;

export function parseMenstruationFlow(value: unknown): FlowReading | null {
  const base = readingBase(value);
  if (base === null || !isObject(value)) return null;
  const flow = value.flow === undefined ? HC_FLOW_UNKNOWN : finite(value.flow);
  if (flow === null || !Number.isInteger(flow) || flow < HC_FLOW_UNKNOWN || flow > HC_FLOW_MAX) return null;
  return { ...base, flow };
}

function nextIsoDay(day: string): string {
  const ms = Date.parse(`${day}T00:00:00Z`) + 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

function flowLevel(flows: readonly number[]): FlowLevel {
  const known = flows.filter((f): f is FlowLevel => f === 1 || f === 2 || f === 3);
  if (known.length === 0) return UNKNOWN_FLOW_AS;
  const counts = new Map<FlowLevel, number>();
  for (const f of known) counts.set(f, (counts.get(f) ?? 0) + 1);
  let best: FlowLevel = known[0] ?? UNKNOWN_FLOW_AS;
  for (const [f, n] of counts) if (n > (counts.get(best) ?? 0) || (n === counts.get(best) && f > best)) best = f;
  return best;
}

export interface PeriodImportPlan {
  periods: PeriodInput[];
  days: string[];
}

function touches(a: { startDay: string; endDay: string }, b: { startDay: string; endDay: string | null }): boolean {
  const bEnd = b.endDay ?? b.startDay;
  return a.startDay <= nextIsoDay(bEnd) && b.startDay <= nextIsoDay(a.endDay);
}

export function planPeriodImport(
  records: readonly unknown[],
  ownPackage: string,
  tzOffsetAt: (unixS: number) => number,
  existing: readonly { startDay: string; endDay: string | null }[],
  seenDays: ReadonlySet<string>,
): PeriodImportPlan {
  const flows = new Map<string, number[]>();
  for (const record of records) {
    const parsed = parseMenstruationFlow(record);
    if (parsed === null || parsed.origin === ownPackage) continue;
    const day = unixToIsoDate(parsed.t, parsed.tzOffsetS ?? tzOffsetAt(parsed.t));
    if (seenDays.has(day)) continue;
    flows.set(day, [...(flows.get(day) ?? []), parsed.flow]);
  }
  const days = [...flows.keys()].sort();
  const runs: { startDay: string; endDay: string; length: number; flows: number[] }[] = [];
  for (const day of days) {
    const last = runs[runs.length - 1];
    const dayFlows = flows.get(day) ?? [];
    if (last !== undefined && nextIsoDay(last.endDay) === day) {
      last.endDay = day;
      last.length++;
      last.flows.push(...dayFlows);
    } else {
      runs.push({ startDay: day, endDay: day, length: 1, flows: [...dayFlows] });
    }
  }
  const periods = runs
    .filter((run) => run.length <= MAX_IMPORTED_PERIOD_DAYS && !existing.some((period) => touches(run, period)))
    .map((run) => ({ startDay: run.startDay, endDay: run.endDay, flow: flowLevel(run.flows) }));
  return { periods, days };
}

export interface HcStepsDay {
  day: string;
  steps: number;
  origins: string[];
}

export const MAX_DAY_STEPS = 200_000;
export const MAX_STEPS_DAYS = 3_660;
const MAX_ORIGINS = 5;
const LOCAL_DAY = /^(\d{4}-\d{2}-\d{2})T/;

export function isStepsOrigin(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && value.length <= 200;
}

export function parseStepsBucket(value: unknown, ownPackage: string): HcStepsDay | null {
  if (!isObject(value) || !isObject(value.result) || typeof value.startTime !== 'string') return null;
  const day = LOCAL_DAY.exec(value.startTime)?.[1];
  if (day === undefined) return null;
  const count = finite(value.result.COUNT_TOTAL);
  if (count === null || count < 1 || count > MAX_DAY_STEPS) return null;
  const raw = Array.isArray(value.result.dataOrigins) ? value.result.dataOrigins : [];
  const origins = [...new Set(raw.filter(isStepsOrigin))].filter((origin) => origin !== ownPackage).slice(0, MAX_ORIGINS).sort();
  return { day, steps: Math.round(count), origins };
}

export function planStepsImport(buckets: readonly unknown[], ownPackage: string): HcStepsDay[] {
  const byDay = new Map<string, HcStepsDay>();
  for (const bucket of buckets) {
    const parsed = parseStepsBucket(bucket, ownPackage);
    if (parsed !== null) byDay.set(parsed.day, parsed);
  }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}

function sameStepsDay(a: HcStepsDay, b: HcStepsDay): boolean {
  return a.steps === b.steps && a.origins.join(',') === b.origins.join(',');
}

export function mergeStepsImport(
  stored: readonly HcStepsDay[],
  fresh: readonly HcStepsDay[],
  fromDay: string,
): { days: HcStepsDay[]; changed: number } {
  const kept = stored.filter((entry) => entry.day < fromDay);
  const previous = new Map(stored.filter((entry) => entry.day >= fromDay).map((entry) => [entry.day, entry]));
  let changed = 0;
  for (const entry of fresh) {
    const before = previous.get(entry.day);
    if (before === undefined || !sameStepsDay(before, entry)) changed++;
    previous.delete(entry.day);
  }
  changed += previous.size;
  const days = [...kept, ...fresh.filter((entry) => entry.day >= fromDay)].sort((a, b) => a.day.localeCompare(b.day)).slice(-MAX_STEPS_DAYS);
  return { days, changed };
}
