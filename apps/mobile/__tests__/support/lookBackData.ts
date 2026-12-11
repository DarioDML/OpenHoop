import type { ActivityRow, DayRecord, MuscleGroup, StrengthSession, StrengthSet, VendorCycle, VendorData, VendorSleep, VendorWorkout, WorkoutRecord } from '@openhoop/core';

import { addDays } from '@/data/derived';
import { createFixtureDays } from '@/data/fixtureSource';
import { storySessions } from '@/data/lookBack/sessions';
import { mergeStoryDays } from '@/data/lookBack/storyDays';
import type { LookBackInput, LookBackSources } from '@/data/lookBack/types';

import { FIXTURE_NOW } from './appData';

const DAY_S = 86_400;
const TZ_OFFSET_S = 3_600;

export const FULL_GAPS: Readonly<Record<number, readonly number[]>> = {
  1: [10, 20],
  2: [9, 19],
  3: [5, 15, 25],
  4: [8, 18],
  5: [3, 7, 11, 15, 19, 23, 27],
  6: [1],
  9: [6],
  10: [12],
  12: [3, 9, 15, 21, 27],
};

export type GapSpec = readonly string[] | Readonly<Record<number, readonly number[]>>;

export interface BandValues {
  avgHr: number | null;
  asleepS: number | null;
  bed: number;
  hrv: number | null;
  restingHr: number | null;
  load: number | null;
  steps: number | null;
}

export interface ImportedValues {
  asleepMin: number;
  bed: number;
  hrv: number | null;
  restingHr: number | null;
  dayStrain: number | null;
}

export const BAND_DEFAULTS: BandValues = { avgHr: 70, asleepS: 25_800, bed: 1410, hrv: 55, restingHr: 56, load: 9, steps: 8_000 };
export const IMPORTED_DEFAULTS: ImportedValues = { asleepMin: 430, bed: 1410, hrv: 55, restingHr: 56, dayStrain: null };

export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) out.push(day);
  return out;
}

function isList(gaps: GapSpec): gaps is readonly string[] {
  return Array.isArray(gaps);
}

export function isGap(day: string, gaps: GapSpec | undefined): boolean {
  if (gaps === undefined) return false;
  if (isList(gaps)) return gaps.includes(day);
  return (gaps[Number(day.slice(5, 7))] ?? []).includes(Number(day.slice(8, 10)));
}

export function localEpoch(day: string, clockMin: number, tzOffsetS: number = TZ_OFFSET_S): number {
  return Date.parse(`${day}T00:00:00Z`) / 1000 + clockMin * 60 - tzOffsetS;
}

function onsetOf(day: string, bed: number): number {
  return localEpoch(day, bed >= 720 ? bed - 1440 : bed);
}

export interface BandOptions {
  gaps?: GapSpec;
  noSleep?: readonly string[];
  values?: (day: string) => Partial<BandValues>;
}

export function bandDays(from: string, to: string, opts: BandOptions = {}): DayRecord[] {
  const template = createFixtureDays(FIXTURE_NOW)[20];
  if (template === undefined) throw new Error('no fixture day');
  return daysBetween(from, to)
    .filter((day) => !isGap(day, opts.gaps))
    .map((day) => {
      const given = opts.values?.(day) ?? {};
      const merged: BandValues = { ...BAND_DEFAULTS, ...given };
      const asleepS = opts.noSleep?.includes(day) === true ? null : merged.asleepS;
      const start = localEpoch(day, 0);
      const onset = onsetOf(day, merged.bed);
      return {
        ...template,
        day,
        start,
        end: start + DAY_S,
        tzOffsetS: TZ_OFFSET_S,
        workouts: [],
        asideWorkouts: [],
        steps: merged.steps,
        heartRate: { ...template.heartRate, avg: merged.avgHr },
        hrv: { ...template.hrv, value: merged.hrv },
        restingHr: { ...template.restingHr, value: merged.restingHr },
        load: { ...template.load, value: merged.load },
        sleep: {
          ...template.sleep,
          asleepS,
          inBedS: asleepS === null ? null : asleepS + 1_800,
          periods:
            asleepS === null
              ? []
              : [{ onset, offset: onset + asleepS + 1_800, asleepS, inBedS: asleepS + 1_800, nap: false, source: 'detected', editId: null }],
        },
      };
    });
}

export interface ImportedOptions {
  gaps?: GapSpec;
  naps?: readonly string[];
  values?: (day: string) => Partial<ImportedValues>;
}

export function importedCycle(startT: number, hrvMs: number | null, over: Partial<VendorCycle> = {}): VendorCycle {
  return {
    startT,
    endT: null,
    tzOffsetS: TZ_OFFSET_S,
    day: '',
    recoveryPct: null,
    restingHr: 56,
    hrvMs,
    skinTempC: null,
    spo2Pct: null,
    respiratoryRate: null,
    dayStrain: null,
    ...over,
  };
}

export function importedSleep(onset: number, asleepMin: number | null, nap: boolean, over: Partial<VendorSleep> = {}): VendorSleep {
  return {
    onset,
    wake: onset + (asleepMin ?? 0) * 60 + 1_800,
    tzOffsetS: TZ_OFFSET_S,
    day: '',
    nap,
    performancePct: null,
    asleepMin,
    inBedMin: asleepMin === null ? null : asleepMin + 30,
    lightMin: null,
    deepMin: null,
    remMin: null,
    awakeMin: null,
    efficiencyPct: null,
    consistencyPct: null,
    respiratoryRate: null,
    ...over,
  };
}

export function emptyVendor(): VendorData {
  return { cycles: [], sleeps: [], workouts: [], journal: [] };
}

export function importedDays(from: string, to: string, opts: ImportedOptions = {}): VendorData {
  const vendor = emptyVendor();
  for (const day of daysBetween(from, to)) {
    if (isGap(day, opts.gaps)) continue;
    const merged: ImportedValues = { ...IMPORTED_DEFAULTS, ...(opts.values?.(day) ?? {}) };
    if (opts.naps?.includes(day) === true) {
      vendor.sleeps.push(importedSleep(localEpoch(day, 14 * 60), 40, true, { day }));
      continue;
    }
    const onset = onsetOf(day, merged.bed);
    vendor.cycles.push(importedCycle(onset, merged.hrv, { day, restingHr: merged.restingHr, dayStrain: merged.dayStrain }));
    vendor.sleeps.push(importedSleep(onset, merged.asleepMin, false, { day }));
  }
  return vendor;
}

export function sourcesOf(p: Partial<LookBackSources> = {}): LookBackSources {
  return { days: [], activities: [], strength: [], vendor: emptyVendor(), hcSteps: [], ...p };
}

export function activityRow(id: number, start: number, end: number, over: Partial<ActivityRow> = {}): ActivityRow {
  return {
    id,
    deviceId: 1,
    source: 'manual',
    detectedStart: null,
    type: 'running',
    start,
    end,
    paused: [],
    note: null,
    deletedAt: null,
    metrics: { activeS: end - start, load: null, loadReason: null, zoneSeconds: [0, 0, 0, 0, 0, 0], avgHr: null, maxHr: null, hrSeconds: 0, activeMinutes: null },
    createdAt: 1,
    updatedAt: 1,
    ...over,
  };
}

export function foundWorkout(start: number, end: number, over: Partial<WorkoutRecord> = {}): WorkoutRecord {
  return { start, end, zoneSeconds: [0, 0, 0, 0, 0], avgHr: 130, maxHr: 160, source: 'auto', label: null, ...over };
}

export function strengthSet(exerciseName: string, muscle: MuscleGroup, weightKg: number, reps: number, over: Partial<StrengthSet> = {}): StrengthSet {
  return {
    id: 0,
    sessionId: 0,
    exerciseKey: `custom:${exerciseName}`,
    exerciseName,
    muscle,
    reps,
    weightKg,
    rpe: null,
    doneAt: 0,
    source: 'manual',
    detected: null,
    ...over,
  };
}

export function strengthSession(id: number, day: string, startClockMin: number, minutes: number, sets: readonly StrengthSet[] = [], over: Partial<StrengthSession> = {}): StrengthSession {
  const startedAt = localEpoch(day, startClockMin);
  return {
    id,
    templateId: null,
    name: 'Session',
    day,
    startedAt,
    endedAt: startedAt + minutes * 60,
    sessionRpe: null,
    motionCursor: null,
    exercises: [],
    sets: sets.map((set, index) => ({ ...set, id: id * 100 + index, sessionId: id, doneAt: startedAt + index * 60 })),
    tombstones: [],
    ...over,
  };
}

export function importedWorkout(startT: number, minutes: number, activity: string | null, over: Partial<VendorWorkout> = {}): VendorWorkout {
  return { startT, endT: startT + minutes * 60, tzOffsetS: TZ_OFFSET_S, day: '', activity, strain: null, avgHr: null, maxHr: null, ...over };
}

export function inputOf(p: Partial<LookBackSources> = {}, distances: ReadonlyMap<number, number> = new Map()): LookBackInput {
  const sources = sourcesOf(p);
  const days = mergeStoryDays(sources);
  return { days, sessions: storySessions(sources, days, distances), strength: sources.strength };
}

function monthIndex(day: string): number {
  return Number(day.slice(5, 7));
}

export function richInput(): LookBackInput {
  const trend = (day: string): Partial<BandValues> => {
    const month = monthIndex(day);
    return { hrv: 50 + month, restingHr: 54 + Math.floor(month / 2), steps: 7_000 + month * 150, asleepS: 25_000 + month * 120, load: 6 + (month % 5) };
  };
  const earlier = bandDays('2025-02-01', '2025-12-31', { gaps: FULL_GAPS, values: (day) => ({ hrv: 48, restingHr: 62, steps: 6_800, asleepS: 24_600, load: 7, bed: 1_400 + (monthIndex(day) % 3) }) });
  const current = bandDays('2026-01-01', '2026-12-31', { gaps: FULL_GAPS, values: trend });
  const months = Array.from({ length: 12 }, (_, index) => index + 1);
  const activities = months.flatMap((month) =>
    [3, 10, 17, 24].map((dayOfMonth, index) => {
      const day = `2026-${String(month).padStart(2, '0')}-${String(dayOfMonth).padStart(2, '0')}`;
      return activityRow(month * 10 + index, localEpoch(day, 600), localEpoch(day, 600 + 45 + month), { type: index % 2 === 0 ? 'running' : 'cycling' });
    }),
  );
  const earlierActivities = [3, 10, 17, 24].map((dayOfMonth, index) => {
    const day = `2025-06-${String(dayOfMonth).padStart(2, '0')}`;
    return activityRow(900 + index, localEpoch(day, 600), localEpoch(day, 630), { type: 'running' });
  });
  const strength = months.flatMap((month) =>
    [5, 19].map((dayOfMonth, index) => strengthSession(month * 10 + index, `2026-${String(month).padStart(2, '0')}-${String(dayOfMonth).padStart(2, '0')}`, 1_080, 50, [strengthSet('Squat', 'quads', 100 + month, 5), strengthSet('Bench press', 'chest', 60 + month, 8), strengthSet('Row', 'back', 55, 10)])),
  );
  const distances = new Map<number, number>(activities.map((row) => [row.id, 8_000 + row.id * 10]));
  return inputOf({ days: [...earlier, ...current], activities: [...activities, ...earlierActivities], strength }, distances);
}

export function shortInput(): LookBackInput {
  const days = bandDays('2026-12-06', '2026-12-26', { gaps: ['2026-12-18'], values: (day) => ({ asleepS: 25_000 + (Number(day.slice(8, 10)) % 4) * 900 }) });
  const activities = ['2026-12-08', '2026-12-12', '2026-12-20'].map((day, index) => activityRow(index + 1, localEpoch(day, 600), localEpoch(day, 650), { type: 'running' }));
  const strength = ['2026-12-09', '2026-12-16'].map((day, index) => strengthSession(index + 1, day, 1_080, 45, [strengthSet('Squat', 'quads', 100, 5), strengthSet('Row', 'back', 55, 10)]));
  return inputOf({ days, activities, strength });
}
