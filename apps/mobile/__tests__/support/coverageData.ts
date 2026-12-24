import { ALGO } from '@openhoop/analytics';
import type { ActivityRow, BodyMeasurement, CuffReading, DayRecord, EcgSummary, HrvTrendRecord, LabResult, OffNightRecord, RoutePoint, SleepPeriodRecord, StrengthSession, StrengthSet, WorkoutRecord } from '@openhoop/core';

import { buildSnapshot, serializeSnapshot, type ConfigEntry } from '@/data/bandConfig';
import { mainNightSpan } from '@/data/dailyDerived';
import { createFixtureDays, createFixtureDevice } from '@/data/fixtureSource';
import { defaultUserData, type JournalAnswer } from '@/data/userData';
import { defaultPlan, type WeeklyPlan } from '@/data/weeklyPlan';

import { FIXTURE_NOW, fixtureEcgActions, type AppDataOverrides } from './appData';

export const COVERAGE_NOW_S = Math.floor(FIXTURE_NOW.getTime() / 1000);
const DAY_S = 86_400;
const FIVE_MIN_S = 300;

function measured<V>(value: V, algo = 'demo@1') {
  return { value, reason: null, coverage: 1, algo };
}

const trend: HrvTrendRecord = { algo: ALGO.hrvTrend, reason: null, meanLn: Math.log(50), low: Math.log(55), high: Math.log(65), status: 'below', nights: 7, referenceNights: 28 };

const flagged: OffNightRecord = {
  algo: ALGO.offNight,
  reason: null,
  flagged: true,
  level: 'first',
  run: 1,
  signals: [
    { signal: 'restingHr', z: 3 },
    { signal: 'respiratory', z: 2.5 },
  ],
  checks: [
    { signal: 'restingHr', value: 60, centre: 55, spread: 1.5, z: 3 },
    { signal: 'respiratory', value: 16, centre: 15, spread: 0.4, z: 2.5 },
  ],
};

const entry = (key: string, valueText: string): ConfigEntry => ({ key, valueText, valueHex: null });
const snapshot = serializeSnapshot(buildSnapshot(COVERAGE_NOW_S - 3600, 'demo', [entry('enable_r22_v4_packets', '1'), entry('make_hrfm_visible', '2')], [entry('enable_rfid', '2')]));

function demoDays(): DayRecord[] {
  const base = createFixtureDays(FIXTURE_NOW);
  return base.map((day, i) => {
    const latest = i === base.length - 1;
    const workout: WorkoutRecord = { start: day.start + 10 * 3600, end: day.start + 10 * 3600 + 2400, zoneSeconds: [0, 300, 600, 900, 480, 120], avgHr: 140, maxHr: 170, source: 'auto', label: 'Run', trigger: 'hr+cadence', possible: false };
    const span = mainNightSpan(day);
    const napAt = (span?.offset ?? day.start) + 6 * 3600;
    const nap: SleepPeriodRecord = { onset: napAt, offset: napAt + 1800, asleepS: 1500, inBedS: 1800, nap: true, source: 'manual', editId: 9 };
    const periods = latest ? [...day.sleep.periods.map((p) => (p.nap ? p : { ...p, source: 'edited' as const, bedOnset: p.onset - 600, bedOffset: p.offset + 300 })), nap] : day.sleep.periods;
    return {
      ...day,
      worn: measured(20 * 3600),
      hrvTrend: trend,
      ...(latest ? { offNight: flagged } : {}),
      workouts: [workout],
      hrvBeatsRejected: measured(0.1),
      loadMaxHr: measured(190),
      loadDose: measured(1000),
      loadValidMinutes: 1200,
      heartRate: { ...day.heartRate, awakeAvg: 80 },
      hrRecovery: { algo: 'hrr.post-effort@1', events: [{ stopT: workout.end, peakHr: 170, hrr60: 20, hrr120: 40 }] },
      cadence: { algo: 'cadence.minute@1', briskMin: 30, vigorousMin: 10, measuredMin: 600 },
      moving: { algo: 'moving.motion3m@1', minutes: 85, measuredMin: 900 },
      sleep: { ...day.sleep, periods, hrDip: measured(12), regularity: measured(80), bank: measured(1800) },
    };
  });
}

export const coverageDays: readonly DayRecord[] = demoDays();

function latestDay(): DayRecord {
  const day = coverageDays[coverageDays.length - 1];
  if (day === undefined) throw new Error('the fixture has no days');
  return day;
}

export const coverageLatest: DayRecord = latestDay();

function liftSet(id: number, sessionId: number, reps: number, weightKg: number): StrengthSet {
  return { id, sessionId, exerciseKey: 'lib:bench_press', exerciseName: 'Bench press', muscle: 'chest', reps, weightKg, rpe: 8, doneAt: coverageLatest.start + 15 * 3600 + id * 120, source: 'manual', detected: null };
}

function lift(id: number, startedAt: number, day: string): StrengthSession {
  return { id, templateId: null, name: 'Demo lift', day, startedAt, endedAt: startedAt + 2400, sessionRpe: 7, motionCursor: null, tombstones: [], exercises: [], sets: [liftSet(id * 10, id, 5, 80), liftSet(id * 10 + 1, id, 5, 80)] };
}

const activity: ActivityRow = {
  id: 7,
  deviceId: 1,
  source: 'live',
  detectedStart: null,
  type: 'running',
  start: coverageLatest.start + 3600,
  end: coverageLatest.start + 3600 + 2400,
  paused: [],
  note: 'Demo note',
  deletedAt: null,
  metrics: { activeS: 2400, load: 10, loadReason: null, zoneSeconds: [0, 300, 600, 900, 480, 120], avgHr: 140, maxHr: 170, hrSeconds: 2400, activeMinutes: null },
  createdAt: 1,
  updatedAt: 1,
};

const route: RoutePoint[] = Array.from({ length: 80 }, (_, i) => ({ tMs: 1_000_000 + i * 20_000, lat: 10 + i * 0.0005, lon: 20, altM: 10 + (i % 5), accuracyM: 5, segment: 0 }));

function lab(id: number, value: number, day: string): LabResult {
  return { id, biomarker: 'glucose', unit: 'mmol/L', value, day, refLow: 3.9, refHigh: 5.6, note: null, createdAt: id };
}

function body(id: number, day: string, weightKg: number): BodyMeasurement {
  return { id, day, weightKg, bodyFatPct: 20, createdAt: id, source: 'manual', origin: null };
}

const ecg: EcgSummary = { id: 4, deviceId: 1, t: COVERAGE_NOW_S - DAY_S, durationMs: 30_000, sampleCount: 3840, rateHz: 128, wrist: 'left', symptoms: [], movementG: null };
const cuff: CuffReading = { id: 1, t: COVERAGE_NOW_S - DAY_S, systolic: 120, diastolic: 80, pulse: 60, createdAt: 1 };

function journal(): Record<string, Record<string, JournalAnswer>> {
  const recent = coverageDays.slice(-30);
  const values = recent
    .map((day) => day.readiness.value)
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);
  const median = values[Math.floor(values.length / 2)] ?? 50;
  const answers: Record<string, Record<string, JournalAnswer>> = Object.fromEntries(recent.map((day, i) => [day.day, { 'caffeine-late': (recent[i + 1]?.readiness.value ?? 100) < median, alcohol: i % 3 === 0 }]));
  return { ...answers, [coverageLatest.day]: { 'caffeine-late': true, alcohol: false } };
}

function series(from: number, to: number): number[] {
  return Array.from({ length: Math.max(1, Math.floor((to - from) / FIVE_MIN_S)) }, (_, i) => from + i * FIVE_MIN_S);
}

export function coverageData(): AppDataOverrides {
  const base = createFixtureDevice(FIXTURE_NOW);
  const plan: WeeklyPlan = { ...defaultPlan(8000), goals: ['loadDays', 'sleepScore', 'strength', 'steps'] };
  return {
    days: [...coverageDays],
    device: {
      ...base,
      model: 'MG',
      serial: 'DEMO-1',
      lastSyncCounts: { saved: 1000, discarded: 0 },
      configSnapshot: snapshot,
      hello: { at: COVERAGE_NOW_S - 600, onWrist: true, charging: false, hrBroadcast: true, sigprocVersion: '1.0.0', pcbaId: 1 },
      band: {
        wear: { phase: 'on', since: COVERAGE_NOW_S - 7200 },
        charging: { charging: false, at: COVERAGE_NOW_S - 600 },
        boot: { lastBootAt: COVERAGE_NOW_S - DAY_S, bootCount: 3, rebootReason: 0x1001, signalProcessingVersion: '1.0.0' },
        battery: { percent: 94, estimated: false, fullChargeMah: 190, fullChargeAt: COVERAGE_NOW_S - 600, cycleCount: 21, reportedAt: COVERAGE_NOW_S - DAY_S },
        batteryTemps: { ambientC: 25, cellC: 30, at: COVERAGE_NOW_S - 600 },
      },
    },
    profile: { birthYear: 1990, maxHeartRate: 190 },
    userData: { ...defaultUserData(), onboardingDone: true, name: 'Robin', heightCm: 180, weightKg: 80, sex: 'male', stepsGoal: 8000, weeklyPlan: plan, journal: journal() },
    bodyMeasurements: [body(1, '2026-10-01', 82), body(2, '2026-11-01', 80)],
    labResults: [lab(1, 5, '2026-08-01'), lab(2, 5.2, '2026-11-10')],
    cuffReadings: [cuff],
    cycle: {
      periods: [
        { id: 1, startDay: '2026-09-01', endDay: '2026-09-05', flow: 2, createdAt: 1 },
        { id: 2, startDay: '2026-09-29', endDay: '2026-10-03', flow: 2, createdAt: 2 },
        { id: 3, startDay: '2026-10-29', endDay: '2026-11-02', flow: 2, createdAt: 3 },
      ],
      symptoms: [{ id: 1, day: coverageLatest.day, symptom: 'cramps', intensity: 2, createdAt: 1 }],
      pregnancy: null,
    },
    strength: {
      customExercises: [],
      templates: [{ id: 7, name: 'Demo template', createdAt: 1, updatedAt: 2, items: [{ exerciseKey: 'lib:bench_press', exerciseName: 'Bench press', muscle: 'chest', sets: 3, reps: 8, weightKg: 60 }] }],
      sessions: [lift(1, coverageLatest.start - 6 * DAY_S, coverageDays[coverageDays.length - 7]?.day ?? coverageLatest.day), lift(2, coverageLatest.start + 15 * 3600, coverageLatest.day)],
    },
    motion: { highRate: true, autoSets: false, bandRecording: false, sets: { 20: { status: 'readable', repsDetected: 5, tutS: 20, tempoS: 2.5, intensityDrop: 0.1, factor: 1, confidence: 'high' }, 21: { status: 'readable', repsDetected: 5, tutS: 20, tempoS: 2.5, intensityDrop: 0.1, factor: 1, confidence: 'high' } } },
    activities: [activity],
    asideActivities: [{ ...activity, id: 99, start: coverageLatest.start, end: coverageLatest.start + 41 * 3600 }],
    setAside: [
      { kind: 'activity', id: 99, day: coverageLatest.day, start: coverageLatest.start, end: coverageLatest.start + 41 * 3600, reason: 'too-long' },
      { kind: 'sleep', day: coverageLatest.day, start: 1000, end: 1000 + 22 * 3600, reason: 'too-long' },
    ],
    routeFor: async () => route,
    ecgRecordings: [ecg],
    ecgActions: { ...fixtureEcgActions(), samples: async () => Array.from({ length: 1000 }, (_, i) => (i % 128 === 40 ? 1000 : 0)) },
    vendorData: { cycles: [{ startT: COVERAGE_NOW_S - 10 * DAY_S, endT: null, tzOffsetS: 0, day: '2026-11-15', recoveryPct: 60, restingHr: 50, hrvMs: 60, skinTempC: 33, spo2Pct: 96, respiratoryRate: 14, dayStrain: 10 }], sleeps: [], workouts: [], journal: [] },
    journalNotes: [{ id: 1, day: coverageLatest.day, body: 'Demo note', tags: [], createdAt: COVERAGE_NOW_S }],
    inbox: [{ id: 'sync:1', kind: 'syncFailed', at: COVERAGE_NOW_S * 1000, read: false }],
    live: { active: true, heartRate: 60, lastRrMs: 1000, updatedAt: COVERAGE_NOW_S },
    heartRateBetween: async (from, to) => series(from, to).map((t) => ({ t, hr: 60 + (t % 7) })),
    spo2Between: async (from, to) => series(from, to).map((t) => ({ t, pct: 96 })),
    hrvSeries: async (from, to) => series(from, to).map((t) => ({ t, ms: 50 })),
    skinTempSeries: async (from, to) => series(from, to).map((t) => ({ t, c: 34 })),
    motionSeries: async (from, to) => series(from, to).map((t) => ({ t, g: 0.02 })),
    heartRateSignal: async (from, to) => series(from, to).map((t) => ({ t, knownS: 300, clearS: 240 })),
    respiratorySeries: async (from, to) => series(from, to).map((t) => ({ t, perMin: 14 })),
    sleepStagesBetween: async (from, to) => series(from, to).map((t, i) => ({ t, stage: (['light', 'deep', 'rem', 'wake'] as const)[i % 4] ?? 'light' })),
    bandEvents: async () => [{ t: COVERAGE_NOW_S - 600, kind: 'wear', text: 'bandPage.event.wearOn' }],
    consoleLines: async () => [{ t: COVERAGE_NOW_S - 600, text: 'demo console line' }],
    syncDiagnostics: async () => ({ unknownFrames: 2, missingRecords: 0, skippedParts: 0, clockOffsetS: 1, readPage: 10, writePage: 12, trimPage: 8 }),
    wearDetection: async () => ({ t: COVERAGE_NOW_S, opticalNear: 8, opticalRatio: 9, ambient: 1, skinTempC: 33 }),
    lastSignal: () => ({ rssi: -60, at: COVERAGE_NOW_S, source: 'connection' }),
    historySamples: async () => ({ from: COVERAGE_NOW_S - 8 * 3600, to: COVERAGE_NOW_S, samples: 3, motionG: [0.1, 0.2, 0.1], skinTempC: [33, 34, 33], rrMs: [1000, 1100, 1000], skinRange: { low: 33, high: 34 }, rrRange: { low: 1000, high: 1100 } }),
    storageStats: async () => ({ databaseBytes: 1_000_000, rawChunks: 10, rawFrames: 100, oldestRawAt: COVERAGE_NOW_S - DAY_S }),
    chargeHistory: async () => [COVERAGE_NOW_S - DAY_S],
  };
}
