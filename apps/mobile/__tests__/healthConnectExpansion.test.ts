import type { DayRecord, Derived, ImportedBodyMeasurement, PeriodInput, SleepPeriodRecord, StageEpochRow } from '@openhoop/core';
import type { HealthConnectRecord, Permission } from 'react-native-health-connect';

import appJson from '../app.json';

import type { HcChangesPage, HcReadType, HealthConnectApi } from '@/data/healthConnectApi';
import { toChangesPage } from '@/data/healthConnectApi';
import { defaultHealthConnectState, parseHealthConnectState, serializeHealthConnectState, withoutToken, type HealthConnectState } from '@/data/healthConnectState';
import { FIRST_IMPORT_DAYS, IMPORT_OVERLAP_DAYS, runHealthConnectSync, type HcSyncContext } from '@/data/healthConnectSync';
import {
  HC_EXPORT_TYPES,
  HC_IMPORT_TYPES,
  activeCaloriesRecords,
  exportRecords,
  overlapShare,
  parseExerciseSession,
  parseLeanBodyMassReading,
  parseMenstruationFlow,
  permissionFor,
  planBodyImport,
  planExerciseImport,
  planPeriodImport,
  sleepSessionRecords,
  sleepStagesFor,
  stepsRecords,
  type HcImportedExercise,
} from '@/lib/healthConnectMapping';

const DAY_S = 86_400;
const HOUR_S = 3_600;
const NOW_S = Date.UTC(2026, 10, 25, 12) / 1000;
const DAY_START = Date.UTC(2026, 10, 25) / 1000;
const ONSET = Date.UTC(2026, 10, 24, 22) / 1000;
const OFFSET = Date.UTC(2026, 10, 25, 6) / 1000;
const WINDOW = { fromS: NOW_S - 30 * DAY_S, nowS: NOW_S, version: 7 };
const OWN = 'app.openhoop.mobile';
const iso = (unixS: number): string => new Date(unixS * 1000).toISOString();

function derived(value: number | null): Derived {
  return { value, reason: value === null ? 'none' : null, coverage: null, algo: 'test' };
}

function period(onset: number, offset: number, extra: Partial<SleepPeriodRecord> = {}): SleepPeriodRecord {
  return { onset, offset, asleepS: offset - onset, inBedS: offset - onset, nap: false, source: 'detected', editId: null, ...extra };
}

function day(overrides: Partial<DayRecord> = {}): DayRecord {
  return {
    deviceId: 1,
    day: '2026-11-25',
    start: DAY_START,
    end: DAY_START + DAY_S,
    tzOffsetS: 0,
    flags: [],
    sleep: {
      periods: [period(ONSET, OFFSET)],
      asleepS: null,
      inBedS: null,
      need: derived(null),
      debt: derived(null),
      consistency: derived(null),
      score: derived(null),
      stages: { algo: 'test', reason: null, coverage: 0.9, totals: { wake: 600, light: 14_400, deep: 7_200, rem: 6_600 } },
    },
    hrv: derived(null),
    restingHr: derived(null),
    respiratoryRate: derived(null),
    spo2: derived(null),
    skinTempC: derived(null),
    skinTempDeviationC: derived(null),
    readiness: derived(null),
    readinessCalibrating: false,
    readinessContributions: null,
    load: derived(null),
    zoneSeconds: [],
    steps: null,
    heartRate: { min: null, avg: null, max: null },
    workouts: [],
    ...overrides,
  };
}

function epochs(from: number, stages: StageEpochRow['stage'][]): StageEpochRow[] {
  return stages.map((stage, i) => ({ t: from + i * 30, stage }));
}

describe('Health Connect expansion: types and permissions', () => {
  it('adds the new types, all off by default', () => {
    expect(HC_EXPORT_TYPES).toEqual(expect.arrayContaining(['activeCalories', 'stepsExport']));
    expect(HC_IMPORT_TYPES).toEqual(expect.arrayContaining(['exerciseImport', 'leanBodyMass', 'menstruation']));
    const state = defaultHealthConnectState();
    expect(Object.values(state.export).some(Boolean)).toBe(false);
    expect(Object.values(state.import).some(Boolean)).toBe(false);
    expect(state.sleepStages).toBe(false);
    expect(state.changeTokens).toEqual({});
  });

  it('asks for the right access per type', () => {
    expect(permissionFor('activeCalories')).toEqual({ accessType: 'write', recordType: 'ActiveCaloriesBurned' });
    expect(permissionFor('stepsExport')).toEqual({ accessType: 'write', recordType: 'Steps' });
    expect(permissionFor('exerciseImport')).toEqual({ accessType: 'read', recordType: 'ExerciseSession' });
    expect(permissionFor('leanBodyMass')).toEqual({ accessType: 'read', recordType: 'LeanBodyMass' });
    expect(permissionFor('menstruation')).toEqual({ accessType: 'read', recordType: 'MenstruationFlow' });
  });

  it('declares every permission it can ask for in the Android manifest', () => {
    const names: Record<string, string> = {
      HeartRate: 'HEART_RATE',
      RestingHeartRate: 'RESTING_HEART_RATE',
      HeartRateVariabilityRmssd: 'HEART_RATE_VARIABILITY',
      SleepSession: 'SLEEP',
      ExerciseSession: 'EXERCISE',
      OxygenSaturation: 'OXYGEN_SATURATION',
      RespiratoryRate: 'RESPIRATORY_RATE',
      SkinTemperature: 'SKIN_TEMPERATURE',
      ActiveCaloriesBurned: 'ACTIVE_CALORIES_BURNED',
      Steps: 'STEPS',
      Weight: 'WEIGHT',
      BodyFat: 'BODY_FAT',
      LeanBodyMass: 'LEAN_BODY_MASS',
      MenstruationFlow: 'MENSTRUATION',
    };
    for (const type of [...HC_EXPORT_TYPES, ...HC_IMPORT_TYPES]) {
      const permission = permissionFor(type);
      const name = names[permission.recordType];
      expect(name).toBeDefined();
      expect(appJson.expo.android.permissions).toContain(`android.permission.health.${permission.accessType.toUpperCase()}_${name ?? ''}`);
    }
  });
});

describe('Health Connect expansion: exports', () => {
  it('turns stage epochs into merged stages inside the session', () => {
    const rows = [...epochs(ONSET - 60, ['wake', 'wake']), ...epochs(ONSET, ['wake', 'light', 'light', 'deep']), ...epochs(ONSET + 300, ['rem', 'rem'])];
    expect(sleepStagesFor(rows, ONSET, OFFSET)).toEqual([
      { startTime: iso(ONSET), endTime: iso(ONSET + 30), stage: 1 },
      { startTime: iso(ONSET + 30), endTime: iso(ONSET + 90), stage: 4 },
      { startTime: iso(ONSET + 90), endTime: iso(ONSET + 120), stage: 5 },
      { startTime: iso(ONSET + 300), endTime: iso(ONSET + 360), stage: 6 },
    ]);
    expect(sleepStagesFor(epochs(OFFSET - 10, ['deep']), ONSET, OFFSET)).toEqual([{ startTime: iso(OFFSET - 10), endTime: iso(OFFSET), stage: 5 }]);
    expect(sleepStagesFor([], ONSET, OFFSET)).toEqual([]);
  });

  it('attaches stages only to a main night whose stages are shown', () => {
    const rows = epochs(ONSET, ['light', 'deep']);
    expect(sleepSessionRecords([day()], WINDOW, rows)[0]?.stages).toHaveLength(2);
    expect(sleepSessionRecords([day()], WINDOW, null)[0]).not.toHaveProperty('stages');
    const hidden = day();
    hidden.sleep.stages = { algo: 'test', reason: 'low-coverage', coverage: 0.2, totals: null };
    expect(sleepSessionRecords([hidden], WINDOW, rows)[0]).not.toHaveProperty('stages');
    const nap = day();
    nap.sleep.periods = [period(ONSET, OFFSET), period(OFFSET + 6 * HOUR_S, OFFSET + 7 * HOUR_S, { nap: true, asleepS: 3_000 })];
    const napRows = epochs(OFFSET + 6 * HOUR_S, ['light']);
    expect(sleepSessionRecords([nap], { ...WINDOW, nowS: NOW_S + DAY_S }, napRows)[1]).not.toHaveProperty('stages');
  });

  it('writes one active calorie value per day inside the window', () => {
    const today = day();
    const old = day({ day: '2026-10-01', start: WINDOW.fromS - DAY_S, end: WINDOW.fromS });
    const missing = day({ day: '2026-11-24', start: DAY_START - DAY_S, end: DAY_START });
    const kcal = (d: DayRecord): number | null => (d === missing ? null : 500.4);
    const records = activeCaloriesRecords([old, missing, today, today], kcal, WINDOW);
    expect(records).toEqual([
      expect.objectContaining({ recordType: 'ActiveCaloriesBurned', startTime: iso(DAY_START), endTime: iso(NOW_S), energy: { value: 500, unit: 'kilocalories' } }),
    ]);
    expect(activeCaloriesRecords([today], () => -1, WINDOW)).toEqual([]);
    expect(exportRecords('activeCalories', { days: [today], exercises: [], minutes: [] }, WINDOW)).toEqual([]);
    expect(exportRecords('activeCalories', { days: [today], exercises: [], minutes: [], activeKcal: () => 300 }, WINDOW)).toHaveLength(1);
  });

  it('writes band steps per hour, once per hour, and cuts the running hour at now', () => {
    const lastHour = Math.floor(NOW_S / HOUR_S) * HOUR_S;
    const hours = [
      { t: DAY_START, steps: 0 },
      { t: DAY_START + HOUR_S, steps: 1_000 },
      { t: lastHour, steps: 200 },
      { t: lastHour - 1_800, steps: 300 },
      { t: lastHour + HOUR_S, steps: 400 },
      { t: DAY_START + 2 * HOUR_S, steps: 90_000 },
    ];
    const records = stepsRecords([day({ stepsByHour: hours }), day({ stepsByHour: [{ t: DAY_START + HOUR_S, steps: 5 }] })], { ...WINDOW, nowS: lastHour + 600 });
    expect(records.map((r) => [r.startTime, r.endTime, r.count])).toEqual([
      [iso(DAY_START + HOUR_S), iso(DAY_START + 2 * HOUR_S), 1_000],
      [iso(lastHour - 1_800), iso(lastHour), 300],
      [iso(lastHour), iso(lastHour + 600), 200],
    ]);
    expect(stepsRecords([day({ stepsByHour: null })], WINDOW)).toEqual([]);
    expect(exportRecords('stepsExport', { days: [day({ stepsByHour: hours })], exercises: [], minutes: [] }, WINDOW).length).toBeGreaterThan(0);
  });
});

function reading(id: string, t: number, extra: Record<string, unknown>, origin = 'com.scale'): Record<string, unknown> {
  return { metadata: { id, dataOrigin: origin }, time: iso(t), ...extra };
}

describe('Health Connect expansion: lean body mass', () => {
  it('parses lean mass defensively', () => {
    expect(parseLeanBodyMassReading(reading('l', NOW_S, { mass: { inKilograms: 60 } }))).toMatchObject({ id: 'l', kg: 60 });
    expect(parseLeanBodyMassReading(reading('l', NOW_S, { mass: { inKilograms: 'x' } }))).toBeNull();
    expect(parseLeanBodyMassReading(reading('l', NOW_S, {}))).toBeNull();
  });

  it('attaches lean mass to the weight of the same app and day, below the weight', () => {
    const weights = [reading('w1', NOW_S, { weight: { inKilograms: 80 } }), reading('w2', NOW_S, { weight: { inKilograms: 70 } }, 'com.other')];
    const leans = [
      reading('l1', NOW_S + 60, { mass: { inKilograms: 60 } }),
      reading('l2', NOW_S, { mass: { inKilograms: 75 } }, 'com.other'),
      reading('l3', NOW_S, { mass: { inKilograms: 50 } }, 'com.nowhere'),
      reading('l4', NOW_S, { mass: { inKilograms: 50 } }, OWN),
    ];
    const plan = planBodyImport(weights, [], OWN, () => 0, leans);
    expect(plan.entries).toEqual<ImportedBodyMeasurement[]>([
      { day: '2026-11-25', weightKg: 80, bodyFatPct: null, leanMassKg: 60, externalId: 'w1', origin: 'com.scale' },
      { day: '2026-11-25', weightKg: 70, bodyFatPct: null, externalId: 'w2', origin: 'com.other' },
    ]);
    expect(plan.leanMassRead).toBe(3);
    expect(plan.leanMassUnmatched).toBe(2);
  });
});

describe('Health Connect expansion: exercise import', () => {
  const session = (id: string, start: number, minutes: number, origin = 'com.runner', type = 56): Record<string, unknown> => ({
    metadata: { id, dataOrigin: origin },
    startTime: iso(start),
    endTime: iso(start + minutes * 60),
    exerciseType: type,
  });

  it('parses a session and names its type', () => {
    expect(parseExerciseSession(session('a', NOW_S, 30))).toEqual({ externalId: 'a', origin: 'com.runner', start: NOW_S, end: NOW_S + 1_800, type: 'running' });
    expect(parseExerciseSession(session('a', NOW_S, 30, 'com.runner', 999))?.type).toBe('other');
    expect(parseExerciseSession(session('a', NOW_S, 0))).toBeNull();
    expect(parseExerciseSession(session('a', NOW_S, 25 * 60))).toBeNull();
    expect(parseExerciseSession({ metadata: { id: '' }, startTime: iso(NOW_S), endTime: iso(NOW_S + 60) })).toBeNull();
    expect(parseExerciseSession('x')).toBeNull();
  });

  it('measures overlap against the shorter of the two', () => {
    expect(overlapShare({ start: 0, end: 100 }, { start: 50, end: 1_000 })).toBe(0.5);
    expect(overlapShare({ start: 0, end: 100 }, { start: 200, end: 300 })).toBe(0);
    expect(overlapShare({ start: 0, end: 0 }, { start: 0, end: 10 })).toBe(0);
  });

  it('skips own sessions, seen ids and sessions that overlap a local activity by half or more', () => {
    const local = [{ start: NOW_S, end: NOW_S + 3_600 }];
    const plan = planExerciseImport(
      [
        session('mine', NOW_S - 7_200, 30, OWN),
        session('seen', NOW_S - 7_200, 30),
        session('dup', NOW_S + 1_800, 60),
        session('half', NOW_S - 1_200, 40),
        session('new', NOW_S - 7_200, 30),
        session('new', NOW_S - 7_200, 30),
        session('twin', NOW_S - 7_100, 30),
      ],
      OWN,
      local,
      new Set(['seen']),
    );
    expect(plan.add.map((e) => e.externalId)).toEqual(['new']);
    expect(plan.duplicates).toEqual(['dup', 'half', 'twin']);
    const plan2 = planExerciseImport([session('less', NOW_S - 1_300, 40)], OWN, local, new Set());
    expect(plan2.add.map((e) => e.externalId)).toEqual(['less']);
  });
});

describe('Health Connect expansion: menstruation import', () => {
  const flow = (id: string, dayIso: string, value?: number, origin = 'com.cycle'): Record<string, unknown> => ({
    metadata: { id, dataOrigin: origin },
    time: `${dayIso}T08:00:00Z`,
    ...(value === undefined ? {} : { flow: value }),
  });

  it('parses flow readings defensively', () => {
    expect(parseMenstruationFlow(flow('a', '2026-11-01', 2))).toMatchObject({ flow: 2 });
    expect(parseMenstruationFlow(flow('a', '2026-11-01'))).toMatchObject({ flow: 0 });
    expect(parseMenstruationFlow(flow('a', '2026-11-01', 4))).toBeNull();
    expect(parseMenstruationFlow(flow('a', '2026-11-01', 1.5))).toBeNull();
  });

  it('groups consecutive days into periods with the most common flow', () => {
    const plan = planPeriodImport(
      [flow('1', '2026-11-01', 3), flow('2', '2026-11-02', 2), flow('3', '2026-11-03', 2), flow('4', '2026-11-20'), flow('5', '2026-11-25', 1, OWN)],
      OWN,
      () => 0,
      [],
      new Set(),
    );
    expect(plan.periods).toEqual<PeriodInput[]>([
      { startDay: '2026-11-01', endDay: '2026-11-03', flow: 2 },
      { startDay: '2026-11-20', endDay: '2026-11-20', flow: 2 },
    ]);
    expect(plan.days).toEqual(['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-20']);
  });

  it('never touches a logged period or a day it already handled', () => {
    const records = [flow('1', '2026-11-01', 1), flow('2', '2026-11-02', 1), flow('3', '2026-11-10', 1), flow('4', '2026-11-20', 1)];
    const plan = planPeriodImport(records, OWN, () => 0, [{ startDay: '2026-11-03', endDay: '2026-11-05' }, { startDay: '2026-11-19', endDay: null }], new Set(['2026-11-10']));
    expect(plan.periods).toEqual([]);
    expect(plan.days).toEqual(['2026-11-01', '2026-11-02', '2026-11-20']);
  });

  it('drops a run longer than a period can be', () => {
    const records = Array.from({ length: 15 }, (_, i) => flow(`${i}`, `2026-11-${String(i + 1).padStart(2, '0')}`, 2));
    expect(planPeriodImport(records, OWN, () => 0, [], new Set()).periods).toEqual([]);
  });
});

describe('Health Connect expansion: state', () => {
  it('parses an older state without the new keys', () => {
    const old = JSON.stringify({ export: { sleep: true }, import: { weight: true, bodyFat: false, steps: false }, afterBandSync: true, steps: [] });
    const parsed = parseHealthConnectState(old);
    expect(parsed.export.sleep).toBe(true);
    expect(parsed.export.activeCalories).toBe(false);
    expect(parsed.import.menstruation).toBe(false);
    expect(parsed.sleepStages).toBe(false);
    expect(parsed.changeTokens).toEqual({});
    expect(parsed.importedExercises).toEqual([]);
    expect(parsed.menstruationDays).toEqual([]);
  });

  it('round-trips the new fields and drops what it does not recognise', () => {
    const state = defaultHealthConnectState();
    state.sleepStages = true;
    state.changeTokens = { exerciseImport: 'tok-1', menstruation: 'tok-2' };
    state.importedExercises = [{ id: 'a', activityId: 3 }, { id: 'b', activityId: null }];
    state.menstruationDays = ['2026-11-01'];
    expect(parseHealthConnectState(serializeHealthConnectState(state))).toEqual(state);
    const messy = parseHealthConnectState(
      JSON.stringify({
        sleepStages: 'yes',
        changeTokens: { exerciseImport: 7, weight: 'nope', menstruation: '' },
        importedExercises: [{ id: 'a', activityId: -1 }, { id: '' }, 'x', { id: 'a', activityId: 2 }],
        menstruationDays: ['2026-11-02', 'today', '2026-11-01', '2026-11-02'],
      }),
    );
    expect(messy.sleepStages).toBe(false);
    expect(messy.changeTokens).toEqual({});
    expect(messy.importedExercises).toEqual([{ id: 'a', activityId: 2 }]);
    expect(messy.menstruationDays).toEqual(['2026-11-01', '2026-11-02']);
  });

  it('forgets the token of a type that is switched off', () => {
    expect(withoutToken({ exerciseImport: 'a', menstruation: 'b' }, 'exerciseImport')).toEqual({ menstruation: 'b' });
    expect(withoutToken({ exerciseImport: 'a' }, 'sleep')).toEqual({ exerciseImport: 'a' });
  });
});

describe('Health Connect expansion: changes page', () => {
  it('reads a changes result defensively', () => {
    expect(
      toChangesPage({
        upsertionChanges: [{ record: { a: 1 } }, {}, null],
        deletionChanges: [{ recordId: 'x' }, { recordId: '' }, 5],
        nextChangesToken: 'next',
        changesTokenExpired: false,
        hasMore: true,
      }),
    ).toEqual({ upserts: [{ a: 1 }], deletions: ['x'], nextToken: 'next', expired: false, hasMore: true });
    expect(toChangesPage({ nextChangesToken: '', changesTokenExpired: true })).toMatchObject({ expired: true, upserts: [], deletions: [] });
    expect(() => toChangesPage({ nextChangesToken: '' })).toThrow();
    expect(() => toChangesPage(null)).toThrow();
  });
});

interface ChangeApi extends HealthConnectApi {
  reads: { type: HcReadType; fromS: number }[];
  tokenRequests: HcReadType[];
  changeCalls: string[];
  inserted: HealthConnectRecord[][];
}

interface ChangeOptions {
  records?: Partial<Record<HcReadType, unknown[]>>;
  pages?: Record<string, HcChangesPage>;
  failChanges?: boolean;
  noChangeLog?: boolean;
}

function changeApi(granted: Permission[], options: ChangeOptions = {}): ChangeApi {
  const api: ChangeApi = {
    reads: [],
    tokenRequests: [],
    changeCalls: [],
    inserted: [],
    availability: async () => 'available',
    grantedPermissions: async () => new Set(granted.map((p) => `${p.accessType}:${p.recordType}`)),
    requestPermissions: async () => new Set(),
    insert: async (records) => {
      api.inserted.push(records);
      return records.length;
    },
    deleteOwn: async () => undefined,
    readAll: async (type, fromS) => {
      api.reads.push({ type, fromS });
      return options.records?.[type] ?? [];
    },
    stepsByDay: async () => [],
    openSettings: () => undefined,
    openStore: async () => undefined,
  };
  if (options.noChangeLog === true) return api;
  api.getChangeLogToken = async (type) => {
    api.tokenRequests.push(type);
    return `fresh-${type}`;
  };
  api.getChanges = async (token) => {
    api.changeCalls.push(token);
    if (options.failChanges === true) throw new Error('changes failed');
    const page = options.pages?.[token];
    if (page === undefined) throw new Error(`unknown token ${token}`);
    return page;
  };
  return api;
}

function syncContext(api: HealthConnectApi, state: HealthConnectState, overrides: Partial<HcSyncContext> = {}): HcSyncContext {
  return {
    api,
    state,
    days: [day()],
    exercises: [],
    exportAllowed: true,
    heartRate: async () => [],
    firstSampleS: async () => null,
    importBody: async (entries) => ({ saved: entries.length, skipped: 0 }),
    sleepStages: async () => [],
    activeKcal: () => null,
    importExercises: async (entries) => entries.map((entry, i) => ({ externalId: entry.externalId, activityId: 100 + i })),
    removeImportedExercise: async () => true,
    importPeriods: async (periods) => periods.length,
    cyclePeriods: [],
    ownPackage: OWN,
    nowS: NOW_S,
    version: 9,
    tzOffsetAt: () => 0,
    ...overrides,
  };
}

const READ_EXERCISE: Permission = { accessType: 'read', recordType: 'ExerciseSession' };
const READ_FLOW: Permission = { accessType: 'read', recordType: 'MenstruationFlow' };
const run = (id: string, start: number): Record<string, unknown> => ({
  metadata: { id, dataOrigin: 'com.runner' },
  startTime: iso(start),
  endTime: iso(start + 1_800),
  exerciseType: 56,
});

function page(over: Partial<HcChangesPage>): HcChangesPage {
  return { upserts: [], deletions: [], nextToken: 'next', expired: false, hasMore: false, ...over };
}

describe('Health Connect expansion: change-log sync', () => {
  it('reads a year the first time, asks for a token first, and keeps it with the imported links', async () => {
    const state = defaultHealthConnectState();
    state.import.exerciseImport = true;
    const api = changeApi([READ_EXERCISE], { records: { ExerciseSession: [run('a', NOW_S - DAY_S)] } });
    const saved: HcImportedExercise[][] = [];
    const outcome = await runHealthConnectSync(
      syncContext(api, state, {
        importExercises: async (entries) => {
          saved.push(entries);
          return entries.map((entry) => ({ externalId: entry.externalId, activityId: 7 }));
        },
      }),
    );
    expect(api.tokenRequests).toEqual(['ExerciseSession']);
    expect(api.reads).toEqual([{ type: 'ExerciseSession', fromS: NOW_S - FIRST_IMPORT_DAYS * DAY_S }]);
    expect(saved[0]?.map((e) => e.externalId)).toEqual(['a']);
    expect(outcome.changeTokens).toEqual({ exerciseImport: 'fresh-ExerciseSession' });
    expect(outcome.importedExercises).toEqual([{ id: 'a', activityId: 7 }]);
    expect(outcome.report.results.exerciseImport).toEqual({ status: 'ok', count: 1 });
  });

  it('pages through changes from the stored token, applies upserts and deletions, and moves the token', async () => {
    const state = defaultHealthConnectState();
    state.import.exerciseImport = true;
    state.changeTokens = { exerciseImport: 't1' };
    state.importedExercises = [{ id: 'gone', activityId: 5 }, { id: 'kept', activityId: 6 }];
    const removed: number[] = [];
    const api = changeApi([READ_EXERCISE], {
      pages: {
        t1: page({ upserts: [run('b', NOW_S - DAY_S)], nextToken: 't2', hasMore: true }),
        t2: page({ deletions: ['gone', 'unknown'], nextToken: 't3' }),
      },
    });
    const outcome = await runHealthConnectSync(
      syncContext(api, state, {
        removeImportedExercise: async (id) => {
          removed.push(id);
          return true;
        },
      }),
    );
    expect(api.changeCalls).toEqual(['t1', 't2']);
    expect(api.reads).toEqual([]);
    expect(removed).toEqual([5]);
    expect(outcome.changeTokens.exerciseImport).toBe('t3');
    expect(outcome.importedExercises).toEqual([{ id: 'kept', activityId: 6 }, { id: 'b', activityId: 100 }]);
    expect(outcome.report.results.exerciseImport).toEqual({ status: 'ok', count: 2 });
  });

  it('falls back to a 30-day read with a fresh token when the token expired', async () => {
    const state = defaultHealthConnectState();
    state.import.exerciseImport = true;
    state.changeTokens = { exerciseImport: 'old' };
    const api = changeApi([READ_EXERCISE], { pages: { old: page({ expired: true, nextToken: '' }) }, records: { ExerciseSession: [] } });
    const outcome = await runHealthConnectSync(syncContext(api, state));
    expect(api.reads).toEqual([{ type: 'ExerciseSession', fromS: NOW_S - IMPORT_OVERLAP_DAYS * DAY_S }]);
    expect(outcome.changeTokens.exerciseImport).toBe('fresh-ExerciseSession');
  });

  it('keeps the old token when reading or storing fails, so the next sync retries', async () => {
    const state = defaultHealthConnectState();
    state.import.exerciseImport = true;
    state.changeTokens = { exerciseImport: 't1' };
    state.importedExercises = [{ id: 'x', activityId: 1 }];
    const failingRead = await runHealthConnectSync(syncContext(changeApi([READ_EXERCISE], { failChanges: true }), state));
    expect(failingRead.report.results.exerciseImport).toEqual({ status: 'error', step: 'read' });
    expect(failingRead.changeTokens.exerciseImport).toBe('t1');
    expect(failingRead.importedExercises).toEqual(state.importedExercises);
    const api = changeApi([READ_EXERCISE], { pages: { t1: page({ upserts: [run('b', NOW_S - DAY_S)], nextToken: 't2' }) } });
    const failingStore = await runHealthConnectSync(
      syncContext(api, state, {
        importExercises: async () => {
          throw new Error('disk full');
        },
      }),
    );
    expect(failingStore.report.results.exerciseImport).toEqual({ status: 'error', step: 'store' });
    expect(failingStore.changeTokens.exerciseImport).toBe('t1');
  });

  it('reports denied, demo and off without reading', async () => {
    const state = defaultHealthConnectState();
    state.import.exerciseImport = true;
    state.import.menstruation = true;
    state.changeTokens = { menstruation: 'm1' };
    const denied = changeApi([]);
    const outcome = await runHealthConnectSync(syncContext(denied, state));
    expect(outcome.report.results).toMatchObject({ exerciseImport: { status: 'denied' }, menstruation: { status: 'denied' } });
    expect(outcome.changeTokens).toEqual({ menstruation: 'm1' });
    const demo = changeApi([READ_EXERCISE]);
    expect((await runHealthConnectSync(syncContext(demo, state, { exportAllowed: false }))).report.results.exerciseImport).toEqual({ status: 'demo' });
    expect(demo.reads).toEqual([]);
    const off = changeApi([READ_EXERCISE, READ_FLOW]);
    expect((await runHealthConnectSync(syncContext(off, defaultHealthConnectState()))).report.results).toEqual({});
    expect(off.reads).toEqual([]);
  });

  it('reads without a token when the store has no change log', async () => {
    const state = defaultHealthConnectState();
    state.import.menstruation = true;
    const api = changeApi([READ_FLOW], { noChangeLog: true, records: { MenstruationFlow: [] } });
    const outcome = await runHealthConnectSync(syncContext(api, state));
    expect(api.reads).toEqual([{ type: 'MenstruationFlow', fromS: NOW_S - FIRST_IMPORT_DAYS * DAY_S }]);
    expect(outcome.changeTokens).toEqual({});
    expect(outcome.report.results.menstruation).toEqual({ status: 'ok', count: 0 });
  });

  it('adds menstruation periods around the logged ones and remembers the days', async () => {
    const state = defaultHealthConnectState();
    state.import.menstruation = true;
    state.menstruationDays = ['2026-10-01'];
    const flows = ['2026-11-01', '2026-11-02', '2026-11-15'].map((d, i) => ({ metadata: { id: `f${i}`, dataOrigin: 'com.cycle' }, time: `${d}T08:00:00Z`, flow: 1 }));
    const stored: PeriodInput[][] = [];
    const api = changeApi([READ_FLOW], { records: { MenstruationFlow: flows } });
    const outcome = await runHealthConnectSync(
      syncContext(api, state, {
        cyclePeriods: [{ startDay: '2026-11-14', endDay: '2026-11-16' }],
        importPeriods: async (periods) => {
          stored.push(periods);
          return periods.length;
        },
      }),
    );
    expect(stored).toEqual([[{ startDay: '2026-11-01', endDay: '2026-11-02', flow: 1 }]]);
    expect(outcome.menstruationDays).toEqual(['2026-10-01', '2026-11-01', '2026-11-02', '2026-11-15']);
    expect(outcome.changeTokens.menstruation).toBe('fresh-MenstruationFlow');
    expect(outcome.report.results.menstruation).toEqual({ status: 'ok', count: 1 });
  });
});

describe('Health Connect expansion: sync of the new exports and lean mass', () => {
  it('writes stages only with the sub-switch on, and active calories and steps when granted', async () => {
    const state = defaultHealthConnectState();
    state.export.sleep = true;
    state.export.activeCalories = true;
    state.export.stepsExport = true;
    const asked: number[] = [];
    const api = changeApi([
      { accessType: 'write', recordType: 'SleepSession' },
      { accessType: 'write', recordType: 'ActiveCaloriesBurned' },
      { accessType: 'write', recordType: 'Steps' },
    ]);
    const ctx = (s: HealthConnectState): HcSyncContext =>
      syncContext(api, s, {
        days: [day({ stepsByHour: [{ t: DAY_START + HOUR_S, steps: 1_000 }] })],
        sleepStages: async (fromS) => {
          asked.push(fromS);
          return epochs(ONSET, ['light', 'deep']);
        },
        activeKcal: () => 400,
      });
    const first = await runHealthConnectSync(ctx(state));
    expect(asked).toEqual([]);
    expect(first.report.results).toEqual({ sleep: { status: 'ok', count: 1 }, activeCalories: { status: 'ok', count: 1 }, stepsExport: { status: 'ok', count: 1 } });
    expect(api.inserted[0]?.[0]).not.toHaveProperty('stages');
    await runHealthConnectSync(ctx({ ...state, sleepStages: true }));
    expect(asked).toHaveLength(1);
    expect(api.inserted[3]?.[0]).toHaveProperty('stages');
  });

  it('clears a night that began before the window from its start, and everything else from the window on', async () => {
    const state = defaultHealthConnectState();
    state.export.sleep = true;
    state.export.activeCalories = true;
    state.sleepStages = true;
    const api = changeApi([
      { accessType: 'write', recordType: 'SleepSession' },
      { accessType: 'write', recordType: 'ActiveCaloriesBurned' },
    ]);
    const cleared: [string, number, number][] = [];
    api.deleteOwn = async (type, fromS, toS) => {
      cleared.push([type, fromS, toS]);
    };
    const cutoff = WINDOW.fromS;
    const edge = day({ day: '2026-10-26', start: cutoff - 12 * HOUR_S, end: cutoff + 12 * HOUR_S });
    edge.sleep.periods = [period(cutoff - 2 * HOUR_S, cutoff + HOUR_S)];
    await runHealthConnectSync(syncContext(api, state, { days: [edge, day()], activeKcal: () => 400 }));
    await runHealthConnectSync(syncContext(api, state, { days: [day()], activeKcal: () => 400 }));
    expect(cleared).toEqual([
      ['SleepSession', cutoff - 2 * HOUR_S, NOW_S],
      ['ActiveCaloriesBurned', cutoff, NOW_S],
      ['SleepSession', cutoff, NOW_S],
      ['ActiveCaloriesBurned', cutoff, NOW_S],
    ]);
  });

  it('reads lean mass with the weights and reports it', async () => {
    const state = defaultHealthConnectState();
    state.import.weight = true;
    state.import.leanBodyMass = true;
    const api = changeApi(
      [
        { accessType: 'read', recordType: 'Weight' },
        { accessType: 'read', recordType: 'LeanBodyMass' },
      ],
      { records: { Weight: [reading('w', NOW_S - 600, { weight: { inKilograms: 80 } })], LeanBodyMass: [reading('l', NOW_S - 600, { mass: { inKilograms: 60 } })] } },
    );
    const calls: [number, boolean, boolean][] = [];
    const outcome = await runHealthConnectSync(
      syncContext(api, state, {
        importBody: async (entries, withFat, withLean) => {
          calls.push([entries.length, withFat, withLean]);
          return { saved: entries.length, skipped: 0 };
        },
      }),
    );
    expect(calls).toEqual([[1, false, true]]);
    expect(outcome.report.results).toEqual({ weight: { status: 'ok', count: 1 }, leanBodyMass: { status: 'ok', count: 1 } });
    const denied = await runHealthConnectSync(syncContext(changeApi([{ accessType: 'read', recordType: 'Weight' }]), state));
    expect(denied.report.results.leanBodyMass).toEqual({ status: 'denied' });
  });
});
