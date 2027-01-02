import type { BodyImportResult, DayRecord, ImportedBodyMeasurement, PeriodInput, StageEpochRow } from '@openhoop/core';
import type { HealthConnectRecord } from 'react-native-health-connect';

import { unixToIsoDate } from '@/lib/dates';
import {
  HC_EXPORT_TYPES,
  HC_RECORD_TYPES,
  exportRecords,
  heartRateRecords,
  lastHeartRateHour,
  mergeStepsImport,
  permissionFor,
  permissionKey,
  planBodyImport,
  planExerciseImport,
  planPeriodImport,
  planStepsImport,
  type HcChangeLogType,
  type HcDataType,
  type HcExercise,
  type HcExportType,
  type HcImportedExercise,
  type HcStepsDay,
  type HeartRateMinute,
} from '@/lib/healthConnectMapping';

import type { HcReadType, HealthConnectApi } from './healthConnectApi';
import {
  MAX_IMPORTED_EXERCISES,
  MAX_MENSTRUATION_DAYS,
  type HcImportedExerciseLink,
  type HcSyncReport,
  type HcTypeResult,
  type HealthConnectState,
} from './healthConnectState';

export const EXPORT_WINDOW_DAYS = 30;
export const FIRST_IMPORT_DAYS = 365;
export const IMPORT_OVERLAP_DAYS = 30;
export const STEPS_CHUNK_DAYS = 31;
export const MAX_CHANGE_PAGES = 50;
const DAY_S = 86_400;
const HOUR_S = 3_600;

export interface HcSyncContext {
  api: HealthConnectApi;
  state: HealthConnectState;
  days: readonly DayRecord[];
  exercises: readonly HcExercise[];
  exportAllowed: boolean;
  heartRate(fromS: number, toS: number): Promise<HeartRateMinute[]>;
  firstSampleS(): Promise<number | null>;
  importBody(entries: ImportedBodyMeasurement[], withBodyFat: boolean, withLeanMass: boolean): Promise<BodyImportResult>;
  sleepStages(fromS: number, toS: number): Promise<StageEpochRow[]>;
  activeKcal(day: DayRecord): number | null;
  importExercises(entries: HcImportedExercise[]): Promise<{ externalId: string; activityId: number }[]>;
  removeImportedExercise(activityId: number): Promise<boolean>;
  importPeriods(periods: PeriodInput[]): Promise<number>;
  cyclePeriods: readonly { startDay: string; endDay: string | null }[];
  ownPackage: string;
  nowS: number;
  version: number;
  tzOffsetAt(unixS: number): number;
}

export interface HcSyncOutcome {
  report: HcSyncReport;
  heartRateCursorS: number | null;
  heartRateRewrite: boolean;
  lastImportS: number | null;
  lastStepsImportS: number | null;
  steps: HcStepsDay[];
  changeTokens: Partial<Record<HcChangeLogType, string>>;
  importedExercises: HcImportedExerciseLink[];
  menstruationDays: string[];
}

export function isGranted(granted: ReadonlySet<string>, type: HcDataType): boolean {
  return granted.has(permissionKey(permissionFor(type)));
}

interface HeartRateOutcome {
  result: HcTypeResult;
  cursor: number | null;
  rewrite: boolean;
}

// A rewrite replaces only hours the local data covers, and stays pending until every record is written again.
async function exportHeartRate(ctx: HcSyncContext, fromS: number): Promise<HeartRateOutcome> {
  const { heartRateCursorS, heartRateRewrite } = ctx.state;
  let written = 0;
  let cursor = heartRateCursorS;
  try {
    const firstS = heartRateRewrite ? await ctx.firstSampleS() : null;
    const rewrite = firstS !== null;
    const start = Math.floor(Math.max(fromS, rewrite ? firstS : (cursor ?? fromS)) / HOUR_S) * HOUR_S;
    if (rewrite) await ctx.api.deleteOwn(HC_RECORD_TYPES.heartRate, start, ctx.nowS);
    for (let sliceFrom = start; sliceFrom <= ctx.nowS; sliceFrom += DAY_S) {
      const sliceTo = Math.min(sliceFrom + DAY_S, ctx.nowS);
      const last = sliceTo === ctx.nowS;
      const minutes = (await ctx.heartRate(sliceFrom, sliceTo)).filter((m) => m.t >= sliceFrom && (last ? m.t <= sliceTo : m.t < sliceTo));
      const records = heartRateRecords(minutes, { fromS: sliceFrom, nowS: ctx.nowS, version: ctx.version });
      if (records.length === 0) continue;
      written += await ctx.api.insert(records);
      cursor = lastHeartRateHour(records) ?? cursor;
    }
  } catch {
    return { result: { status: 'error', step: 'write' }, cursor: heartRateRewrite ? heartRateCursorS : cursor, rewrite: heartRateRewrite };
  }
  return { result: { status: 'ok', count: written }, cursor, rewrite: false };
}

// A night that began before the window is written again in full, so what it replaces goes from its start, also when an edit moved its end into the window.
function clearFrom(records: readonly HealthConnectRecord[], fromS: number): number {
  return records.reduce((from, record) => (record.recordType === 'SleepSession' ? Math.min(from, Math.floor(Date.parse(record.startTime) / 1000)) : from), fromS);
}

async function exportType(ctx: HcSyncContext, type: Exclude<HcExportType, 'heartRate'>, fromS: number): Promise<HcTypeResult> {
  try {
    const stageEpochs = type === 'sleep' && ctx.state.sleepStages ? await ctx.sleepStages(fromS - DAY_S, ctx.nowS) : null;
    const records = exportRecords(
      type,
      { days: ctx.days, exercises: ctx.exercises, minutes: [], stageEpochs, activeKcal: (day) => ctx.activeKcal(day) },
      { fromS, nowS: ctx.nowS, version: ctx.version },
    );
    await ctx.api.deleteOwn(HC_RECORD_TYPES[type], clearFrom(records, fromS), ctx.nowS);
    const written = records.length === 0 ? 0 : await ctx.api.insert(records);
    return { status: 'ok', count: written };
  } catch {
    return { status: 'error', step: 'write' };
  }
}

async function importBody(ctx: HcSyncContext, granted: ReadonlySet<string>): Promise<{ results: Partial<Record<HcDataType, HcTypeResult>>; done: boolean }> {
  const { state } = ctx;
  const results: Partial<Record<HcDataType, HcTypeResult>> = {};
  if (!state.import.weight || !isGranted(granted, 'weight')) {
    if (state.import.weight) results.weight = { status: 'denied' };
    if (state.import.bodyFat) results.bodyFat = { status: 'denied' };
    if (state.import.leanBodyMass) results.leanBodyMass = { status: 'denied' };
    return { results, done: false };
  }
  const readFat = state.import.bodyFat && isGranted(granted, 'bodyFat');
  if (state.import.bodyFat && !readFat) results.bodyFat = { status: 'denied' };
  const readLean = state.import.leanBodyMass && isGranted(granted, 'leanBodyMass');
  if (state.import.leanBodyMass && !readLean) results.leanBodyMass = { status: 'denied' };
  const fromS = state.lastImportS === null ? ctx.nowS - FIRST_IMPORT_DAYS * DAY_S : state.lastImportS - IMPORT_OVERLAP_DAYS * DAY_S;
  let weights: unknown[];
  let fats: unknown[] = [];
  let leans: unknown[] = [];
  try {
    weights = await ctx.api.readAll('Weight', fromS, ctx.nowS);
  } catch {
    results.weight = { status: 'error', step: 'read' };
    if (readFat) results.bodyFat = { status: 'error', step: 'read' };
    if (readLean) results.leanBodyMass = { status: 'error', step: 'read' };
    return { results, done: false };
  }
  let fatFailed = false;
  if (readFat) {
    try {
      fats = await ctx.api.readAll('BodyFat', fromS, ctx.nowS);
    } catch {
      fatFailed = true;
      results.bodyFat = { status: 'error', step: 'read' };
    }
  }
  let leanFailed = false;
  if (readLean) {
    try {
      leans = await ctx.api.readAll('LeanBodyMass', fromS, ctx.nowS);
    } catch {
      leanFailed = true;
      results.leanBodyMass = { status: 'error', step: 'read' };
    }
  }
  const plan = planBodyImport(weights, fats, ctx.ownPackage, ctx.tzOffsetAt, leans);
  const withFat = readFat && !fatFailed;
  const withLean = readLean && !leanFailed;
  try {
    const stored = await ctx.importBody(plan.entries, withFat, withLean);
    results.weight = { status: 'ok', count: stored.saved };
    if (withFat) results.bodyFat = { status: 'ok', count: plan.entries.filter((e) => e.bodyFatPct !== null).length };
    if (withLean) results.leanBodyMass = { status: 'ok', count: plan.entries.filter((e) => e.leanMassKg !== null && e.leanMassKg !== undefined).length };
  } catch {
    results.weight = { status: 'error', step: 'store' };
    if (withFat) results.bodyFat = { status: 'error', step: 'store' };
    if (withLean) results.leanBodyMass = { status: 'error', step: 'store' };
    return { results, done: false };
  }
  return { results, done: !fatFailed && !leanFailed };
}

function localMidnight(ctx: HcSyncContext, unixS: number): number {
  const dayStart = Math.floor((unixS + ctx.tzOffsetAt(unixS)) / DAY_S) * DAY_S;
  return dayStart - ctx.tzOffsetAt(dayStart - ctx.tzOffsetAt(unixS));
}

interface StepsOutcome {
  result: HcTypeResult | null;
  steps: HcStepsDay[];
  lastStepsImportS: number | null;
}

async function importSteps(ctx: HcSyncContext, granted: ReadonlySet<string>): Promise<StepsOutcome> {
  const { state } = ctx;
  const unchanged = { steps: state.steps, lastStepsImportS: state.lastStepsImportS };
  if (!state.import.steps) return { result: null, ...unchanged };
  if (!isGranted(granted, 'steps')) return { result: { status: 'denied' }, ...unchanged };
  const startS = state.lastStepsImportS === null ? ctx.nowS - FIRST_IMPORT_DAYS * DAY_S : state.lastStepsImportS - IMPORT_OVERLAP_DAYS * DAY_S;
  const fromS = localMidnight(ctx, startS);
  const buckets: unknown[] = [];
  try {
    let sliceFrom = fromS;
    while (sliceFrom < ctx.nowS) {
      const sliceTo = Math.min(localMidnight(ctx, sliceFrom + STEPS_CHUNK_DAYS * DAY_S + DAY_S / 2), ctx.nowS);
      if (sliceTo <= sliceFrom) break;
      buckets.push(...(await ctx.api.stepsByDay(sliceFrom, sliceTo)));
      sliceFrom = sliceTo;
    }
  } catch {
    return { result: { status: 'error', step: 'read' }, ...unchanged };
  }
  const fresh = planStepsImport(buckets, ctx.ownPackage);
  const merged = mergeStepsImport(state.steps, fresh, unixToIsoDate(fromS, ctx.tzOffsetAt(fromS)));
  return { result: { status: 'ok', count: merged.changed }, steps: merged.days, lastStepsImportS: ctx.nowS };
}

interface ChangeRead {
  upserts: unknown[];
  deletions: string[];
  token: string | undefined;
}

async function readChanges(ctx: HcSyncContext, type: HcChangeLogType, recordType: HcReadType): Promise<ChangeRead> {
  const { api } = ctx;
  const getToken = api.getChangeLogToken?.bind(api);
  const getChanges = api.getChanges?.bind(api);
  const stored = ctx.state.changeTokens[type];
  if (getToken === undefined || getChanges === undefined) {
    return { upserts: await api.readAll(recordType, ctx.nowS - FIRST_IMPORT_DAYS * DAY_S, ctx.nowS), deletions: [], token: undefined };
  }
  if (stored === undefined) {
    const token = await getToken(recordType);
    return { upserts: await api.readAll(recordType, ctx.nowS - FIRST_IMPORT_DAYS * DAY_S, ctx.nowS), deletions: [], token };
  }
  const upserts: unknown[] = [];
  const deletions: string[] = [];
  let cursor = stored;
  for (let page = 0; page < MAX_CHANGE_PAGES; page++) {
    const result = await getChanges(cursor);
    if (result.expired) {
      const token = await getToken(recordType);
      return { upserts: await api.readAll(recordType, ctx.nowS - IMPORT_OVERLAP_DAYS * DAY_S, ctx.nowS), deletions: [], token };
    }
    upserts.push(...result.upserts);
    deletions.push(...result.deletions);
    cursor = result.nextToken;
    if (!result.hasMore) break;
  }
  return { upserts, deletions, token: cursor };
}

interface ChangeLogOutcome<T> {
  result: HcTypeResult | null;
  token: string | undefined;
  kept: T;
}

async function changeLogImport<T>(
  ctx: HcSyncContext,
  granted: ReadonlySet<string>,
  type: HcChangeLogType,
  kept: T,
  apply: (read: ChangeRead) => Promise<{ count: number; kept: T }>,
): Promise<ChangeLogOutcome<T>> {
  const token = ctx.state.changeTokens[type];
  const unchanged = { token, kept };
  if (!ctx.state.import[type]) return { result: null, ...unchanged };
  if (!isGranted(granted, type)) return { result: { status: 'denied' }, ...unchanged };
  if (type === 'exerciseImport' && !ctx.exportAllowed) return { result: { status: 'demo' }, ...unchanged };
  const recordType = HC_RECORD_TYPES[type];
  if (recordType !== 'ExerciseSession' && recordType !== 'MenstruationFlow') return { result: null, ...unchanged };
  let read: ChangeRead;
  try {
    read = await readChanges(ctx, type, recordType);
  } catch {
    return { result: { status: 'error', step: 'read' }, ...unchanged };
  }
  try {
    const applied = await apply(read);
    return { result: { status: 'ok', count: applied.count }, token: read.token ?? token, kept: applied.kept };
  } catch {
    return { result: { status: 'error', step: 'store' }, ...unchanged };
  }
}

async function applyExercises(ctx: HcSyncContext, read: ChangeRead): Promise<{ count: number; kept: HcImportedExerciseLink[] }> {
  const links = new Map(ctx.state.importedExercises.map((link) => [link.id, link]));
  let count = 0;
  for (const id of read.deletions) {
    const link = links.get(id);
    if (link === undefined) continue;
    if (link.activityId !== null && (await ctx.removeImportedExercise(link.activityId))) count++;
    links.delete(id);
  }
  const plan = planExerciseImport(read.upserts, ctx.ownPackage, ctx.exercises, new Set(links.keys()));
  for (const id of plan.duplicates) links.set(id, { id, activityId: null });
  const saved = plan.add.length === 0 ? [] : await ctx.importExercises(plan.add);
  for (const entry of saved) links.set(entry.externalId, { id: entry.externalId, activityId: entry.activityId });
  count += saved.length;
  return { count, kept: [...links.values()].slice(-MAX_IMPORTED_EXERCISES) };
}

async function applyPeriods(ctx: HcSyncContext, read: ChangeRead): Promise<{ count: number; kept: string[] }> {
  const seen = new Set(ctx.state.menstruationDays);
  const plan = planPeriodImport(read.upserts, ctx.ownPackage, ctx.tzOffsetAt, ctx.cyclePeriods, seen);
  const count = plan.periods.length === 0 ? 0 : await ctx.importPeriods(plan.periods);
  for (const day of plan.days) seen.add(day);
  return { count, kept: [...seen].sort().slice(-MAX_MENSTRUATION_DAYS) };
}

export async function runHealthConnectSync(ctx: HcSyncContext): Promise<HcSyncOutcome> {
  const granted = await ctx.api.grantedPermissions();
  const results: Partial<Record<HcDataType, HcTypeResult>> = {};
  const fromS = ctx.nowS - EXPORT_WINDOW_DAYS * DAY_S;
  let { heartRateCursorS, heartRateRewrite } = ctx.state;
  for (const type of HC_EXPORT_TYPES) {
    if (!ctx.state.export[type]) continue;
    if (!ctx.exportAllowed) {
      results[type] = { status: 'demo' };
      continue;
    }
    if (!isGranted(granted, type)) {
      results[type] = { status: 'denied' };
      continue;
    }
    if (type === 'heartRate') {
      const outcome = await exportHeartRate(ctx, fromS);
      results.heartRate = outcome.result;
      heartRateCursorS = outcome.cursor;
      heartRateRewrite = outcome.rewrite;
      continue;
    }
    results[type] = await exportType(ctx, type, fromS);
  }
  const imported = await importBody(ctx, granted);
  Object.assign(results, imported.results);
  const steps = await importSteps(ctx, granted);
  if (steps.result !== null) results.steps = steps.result;
  const exercises = await changeLogImport(ctx, granted, 'exerciseImport', ctx.state.importedExercises, (read) => applyExercises(ctx, read));
  if (exercises.result !== null) results.exerciseImport = exercises.result;
  const periods = await changeLogImport(ctx, granted, 'menstruation', ctx.state.menstruationDays, (read) => applyPeriods(ctx, read));
  if (periods.result !== null) results.menstruation = periods.result;
  const changeTokens: Partial<Record<HcChangeLogType, string>> = {};
  if (exercises.token !== undefined) changeTokens.exerciseImport = exercises.token;
  if (periods.token !== undefined) changeTokens.menstruation = periods.token;
  return {
    report: { at: ctx.nowS, results },
    heartRateCursorS,
    heartRateRewrite,
    lastImportS: imported.done ? ctx.nowS : ctx.state.lastImportS,
    lastStepsImportS: steps.lastStepsImportS,
    steps: steps.steps,
    changeTokens,
    importedExercises: exercises.kept,
    menstruationDays: periods.kept,
  };
}
