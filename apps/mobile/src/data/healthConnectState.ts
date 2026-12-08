import {
  HC_CHANGE_LOG_TYPES,
  HC_EXPORT_TYPES,
  HC_IMPORT_TYPES,
  MAX_DAY_STEPS,
  MAX_STEPS_DAYS,
  isStepsOrigin,
  type HcChangeLogType,
  type HcDataType,
  type HcExportType,
  type HcImportType,
  type HcPreferences,
  type HcStepsDay,
} from '@/lib/healthConnectMapping';

export const HEALTH_CONNECT_STATE_KEY = 'healthConnect.state';

export type HcTypeResult =
  | { status: 'ok'; count: number }
  | { status: 'denied' }
  | { status: 'demo' }
  | { status: 'error'; step: HcFailedStep };

export type HcFailedStep = 'read' | 'write' | 'store';

export interface HcSyncReport {
  at: number;
  results: Partial<Record<HcDataType, HcTypeResult>>;
}

export interface HcImportedExerciseLink {
  id: string;
  activityId: number | null;
}

export interface HealthConnectState extends HcPreferences {
  sleepStages: boolean;
  changeTokens: Partial<Record<HcImportType, string>>;
  importedExercises: HcImportedExerciseLink[];
  menstruationDays: string[];
  afterBandSync: boolean;
  heartRateCursorS: number | null;
  heartRateRewrite: boolean;
  lastImportS: number | null;
  lastStepsImportS: number | null;
  lastSync: HcSyncReport | null;
  steps: HcStepsDay[];
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

const ALL_TYPES: readonly HcDataType[] = [...HC_EXPORT_TYPES, ...HC_IMPORT_TYPES];
const STEPS: readonly HcFailedStep[] = ['read', 'write', 'store'];
const MAX_COUNT = 10_000_000;
export const MAX_IMPORTED_EXERCISES = 2_000;
export const MAX_MENSTRUATION_DAYS = 3_660;
const MAX_TOKEN_LENGTH = 4_096;
const MAX_ID_LENGTH = 200;

function exportOff(): Record<HcExportType, boolean> {
  return {
    heartRate: false,
    restingHeartRate: false,
    hrv: false,
    sleep: false,
    exercise: false,
    spo2: false,
    respiratoryRate: false,
    skinTemperature: false,
    activeCalories: false,
    stepsExport: false,
  };
}

function importOff(): Record<HcImportType, boolean> {
  return { weight: false, bodyFat: false, steps: false, exerciseImport: false, leanBodyMass: false, menstruation: false };
}

export function defaultHealthConnectState(): HealthConnectState {
  return {
    export: exportOff(),
    import: importOff(),
    sleepStages: false,
    changeTokens: {},
    importedExercises: [],
    menstruationDays: [],
    afterBandSync: false,
    heartRateCursorS: null,
    heartRateRewrite: false,
    lastImportS: null,
    lastStepsImportS: null,
    lastSync: null,
    steps: [],
  };
}

/** The same choices without anything that reads from the health store. */
export function withoutImports(state: HealthConnectState): HealthConnectState {
  return { ...state, import: importOff() };
}

export function withoutToken(tokens: Partial<Record<HcImportType, string>>, type: HcDataType): Partial<Record<HcImportType, string>> {
  const next = { ...tokens };
  for (const key of HC_IMPORT_TYPES) if (key === type) delete next[key];
  return next;
}

export function keepImportResults(before: HcSyncReport | null, after: HcSyncReport): HcSyncReport {
  const results = { ...after.results };
  for (const type of HC_IMPORT_TYPES) {
    const kept = before?.results[type];
    if (results[type] === undefined && kept !== undefined) results[type] = kept;
  }
  return { at: after.at, results };
}

function isRecord(value: Json | undefined): value is { [key: string]: Json } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function unixOrNull(value: Json | undefined): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function parseFlags<T extends string>(value: Json | undefined, types: readonly T[], out: Record<T, boolean>): Record<T, boolean> {
  if (!isRecord(value)) return out;
  for (const type of types) out[type] = value[type] === true;
  return out;
}

function parseResult(value: Json | undefined): HcTypeResult | null {
  if (!isRecord(value)) return null;
  const { status } = value;
  if (status === 'ok') {
    const { count } = value;
    return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 && count <= MAX_COUNT ? { status, count } : null;
  }
  if (status === 'denied' || status === 'demo') return { status };
  if (status === 'error') {
    const step = STEPS.find((s) => s === value.step);
    return step === undefined ? null : { status, step };
  }
  return null;
}

function parseReport(value: Json | undefined): HcSyncReport | null {
  if (!isRecord(value)) return null;
  const at = unixOrNull(value.at);
  if (at === null) return null;
  const results: Partial<Record<HcDataType, HcTypeResult>> = {};
  if (isRecord(value.results)) {
    for (const type of ALL_TYPES) {
      const result = parseResult(value.results[type]);
      if (result !== null) results[type] = result;
    }
  }
  return { at, results };
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function parseStepsDay(value: Json | undefined): HcStepsDay | null {
  if (!isRecord(value)) return null;
  const { day, steps, origins } = value;
  if (typeof day !== 'string' || !ISO_DAY.test(day)) return null;
  if (typeof steps !== 'number' || !Number.isSafeInteger(steps) || steps < 1 || steps > MAX_DAY_STEPS) return null;
  if (!Array.isArray(origins)) return null;
  return { day, steps, origins: origins.filter(isStepsOrigin) };
}

function parseSteps(value: Json | undefined): HcStepsDay[] {
  if (!Array.isArray(value)) return [];
  const byDay = new Map<string, HcStepsDay>();
  for (const item of value) {
    const parsed = parseStepsDay(item);
    if (parsed !== null) byDay.set(parsed.day, parsed);
  }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)).slice(-MAX_STEPS_DAYS);
}

function parseTokens(value: Json | undefined): Partial<Record<HcChangeLogType, string>> {
  const out: Partial<Record<HcChangeLogType, string>> = {};
  if (!isRecord(value)) return out;
  for (const type of HC_CHANGE_LOG_TYPES) {
    const token = value[type];
    if (typeof token === 'string' && token !== '' && token.length <= MAX_TOKEN_LENGTH) out[type] = token;
  }
  return out;
}

function parseExerciseLinks(value: Json | undefined): HcImportedExerciseLink[] {
  if (!Array.isArray(value)) return [];
  const byId = new Map<string, HcImportedExerciseLink>();
  for (const item of value) {
    if (!isRecord(item)) continue;
    const { id, activityId } = item;
    if (typeof id !== 'string' || id === '' || id.length > MAX_ID_LENGTH) continue;
    const linked = typeof activityId === 'number' && Number.isSafeInteger(activityId) && activityId > 0 ? activityId : null;
    byId.delete(id);
    byId.set(id, { id, activityId: linked });
  }
  return [...byId.values()].slice(-MAX_IMPORTED_EXERCISES);
}

function parseDays(value: Json | undefined): string[] {
  if (!Array.isArray(value)) return [];
  const days = new Set<string>();
  for (const item of value) if (typeof item === 'string' && ISO_DAY.test(item)) days.add(item);
  return [...days].sort().slice(-MAX_MENSTRUATION_DAYS);
}

export function parseHealthConnectState(raw: string | null): HealthConnectState {
  const base = defaultHealthConnectState();
  if (raw === null || raw === '') return base;
  let parsed: Json;
  try {
    parsed = JSON.parse(raw) as Json;
  } catch {
    return base;
  }
  if (!isRecord(parsed)) return base;
  return {
    export: parseFlags(parsed.export, HC_EXPORT_TYPES, exportOff()),
    import: parseFlags(parsed.import, HC_IMPORT_TYPES, importOff()),
    sleepStages: parsed.sleepStages === true,
    changeTokens: parseTokens(parsed.changeTokens),
    importedExercises: parseExerciseLinks(parsed.importedExercises),
    menstruationDays: parseDays(parsed.menstruationDays),
    afterBandSync: parsed.afterBandSync === true,
    heartRateCursorS: unixOrNull(parsed.heartRateCursorS),
    heartRateRewrite: parsed.heartRateRewrite === true,
    lastImportS: unixOrNull(parsed.lastImportS),
    lastStepsImportS: unixOrNull(parsed.lastStepsImportS),
    lastSync: parseReport(parsed.lastSync),
    steps: parseSteps(parsed.steps),
  };
}

export function serializeHealthConnectState(state: HealthConnectState): string {
  return JSON.stringify(state);
}

export function anyTypeEnabled(prefs: HcPreferences): boolean {
  return HC_EXPORT_TYPES.some((type) => prefs.export[type]) || HC_IMPORT_TYPES.some((type) => prefs.import[type]);
}
