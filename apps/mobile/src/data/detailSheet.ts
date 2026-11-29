import type { SleepStage } from '@openhoop/analytics';
import type { DayRecord, StageEpochRow } from '@openhoop/core';
import type { Href } from 'expo-router';

import type { TranslationKey } from '@/i18n';
import { formatNumber, formatSigned } from '@/lib/format';
import { displayLoadRange, toDisplayLoadOrNull } from '@/lib/loadDisplay';
import { temperatureDeltaIn, temperatureIn, temperatureRangeIn, type UnitKey } from '@/lib/units';
import { displayedZones } from '@/ui/ZoneBar';

import { formatWeekday } from './activityDerived';
import { formatHm, mainNightSpan, sleepEfficiency } from './dailyDerived';
import { addDays, baselineAt, shownLoad, visibleReadiness, type Baseline, type MetricKey } from './derived';
import { loadBandAt } from './loadDerived';
import { RESTORATIVE_TYPICAL, fallAsleepS, hoursVsNeedPct, nightEvents, restorativePct, typicalStageRanges, type Range } from './sleepDerived';
import { TERMS, type TermId } from './terms';
import type { Language, ParityLevel, Units } from './types';

export type DetailExtra = 'stageTiming' | 'zoneSources' | 'wakeTimes';
export type HeartRateStat = 'min' | 'avg' | 'max';

export type DetailPart = { kind: 'stage'; stage: SleepStage } | { kind: 'zone'; zone: number } | { kind: 'heartRate'; stat: HeartRateStat };

export interface DetailTypical {
  low: string;
  high: string;
  inRange: boolean | null;
  inside: number;
  of: number;
}

export interface DetailPoint {
  day: string;
  label: string;
  value: number | null;
}

export interface DetailContent {
  value: string | null;
  unit: UnitKey | null;
  caption?: string;
  typical?: DetailTypical;
  band?: Range;
  last7: DetailPoint[];
  history: boolean;
  whatItIs: TranslationKey;
  level: ParityLevel | null;
  href: Href | null;
  extra?: DetailExtra;
}

export interface DetailOptions {
  language?: Language;
  units?: Units;
  part?: DetailPart;
  epochs?: ReadonlyMap<string, readonly StageEpochRow[]>;
  calories?: (day: DayRecord) => number | null;
  steps?: (day: DayRecord) => number | null;
}

interface Context {
  language: Language;
  units: Units;
  part: DetailPart | undefined;
  epochs: ReadonlyMap<string, readonly StageEpochRow[]>;
  calories: ((day: DayRecord) => number | null) | undefined;
  steps: ((day: DayRecord) => number | null) | undefined;
  days: readonly DayRecord[];
}

type Shape = 'int' | 'dec1' | 'signed2' | 'hm';
type Path = '/readiness' | '/sleep' | '/sleep/need' | '/training' | '/training/target' | '/training/steps' | '/training/calories' | '/health/heart-rate' | '/health/stress' | '/health/body-age' | '/health/vo2max' | '/band' | '/strength' | VitalPath;
type VitalPath = '/health/vital/hrv' | '/health/vital/resting-heart-rate' | '/health/vital/respiratory-rate' | '/health/vital/blood-oxygen' | '/health/vital/skin-temperature';

interface Spec {
  of?: (day: DayRecord, ctx: Context, index: number) => number | null;
  shape: Shape;
  unit: UnitKey | null;
  typical?: (days: readonly DayRecord[], index: number, ctx: Context) => Range | null;
  path: Path | null;
  extra?: DetailExtra;
}

const HOUR_S = 3600;
const LAST_COUNT = 7;

const hours = (seconds: number | null | undefined): number | null => (seconds === null || seconds === undefined ? null : seconds / HOUR_S);

const baseline =
  (key: MetricKey) =>
  (days: readonly DayRecord[], index: number): Range | null => {
    const b: Baseline | null = baselineAt(days, index, key);
    return b === null ? null : { low: b.low, high: b.high };
  };

export function detailEpochsKey(day: DayRecord): string {
  return day.day;
}

function epochsOf(day: DayRecord, ctx: Context): readonly StageEpochRow[] | null {
  return ctx.epochs.get(detailEpochsKey(day)) ?? null;
}

function eventsOf(day: DayRecord, ctx: Context): ReturnType<typeof nightEvents> {
  const night = mainNightSpan(day);
  const epochs = epochsOf(day, ctx);
  return night === null || epochs === null || epochs.length === 0 ? null : nightEvents(epochs, night.onset);
}

function stageOf(ctx: Context): SleepStage | null {
  return ctx.part?.kind === 'stage' ? ctx.part.stage : null;
}

function zoneSecondsOf(day: DayRecord, ctx: Context): number | null {
  const zones = displayedZones(day.zoneSeconds);
  if (ctx.part?.kind === 'zone') return zones[ctx.part.zone] ?? null;
  return zones.length === 0 ? null : zones.reduce((a, b) => a + b, 0);
}

function heartRateOf(day: DayRecord, ctx: Context): number | null {
  const stat = ctx.part?.kind === 'heartRate' ? ctx.part.stat : 'avg';
  return day.heartRate[stat];
}

const NO_HISTORY = (path: Path | null): Spec => ({ shape: 'int', unit: null, path });

const SPECS: Readonly<Record<TermId, Spec>> = {
  readiness: { of: (d) => visibleReadiness(d).value, shape: 'int', unit: 'unit.percent', path: '/readiness' },
  hrv: { of: (d) => d.hrv.value, shape: 'int', unit: 'unit.ms', typical: baseline('hrv'), path: '/health/vital/hrv' },
  hrvTrend: NO_HISTORY('/health/vital/hrv'),
  restingHr: { of: (d) => d.restingHr.value, shape: 'int', unit: 'unit.bpm', typical: baseline('restingHr'), path: '/health/vital/resting-heart-rate' },
  respiratoryRate: { of: (d) => d.respiratoryRate.value, shape: 'dec1', unit: 'unit.perMin', typical: baseline('respiratoryRate'), path: '/health/vital/respiratory-rate' },
  beatQuality: { of: (d) => d.hrvBeatsRejected?.value ?? null, shape: 'int', unit: 'unit.percent', path: '/health/vital/hrv' },
  spo2: { of: (d) => d.spo2.value, shape: 'dec1', unit: 'unit.percent', typical: baseline('spo2'), path: '/health/vital/blood-oxygen' },
  skinTemp: {
    of: (d, ctx) => (d.skinTempC.value === null ? null : temperatureIn(d.skinTempC.value, ctx.units)),
    shape: 'dec1',
    unit: 'temperature',
    typical: (days, index, ctx) => {
      const b = baselineAt(days, index, 'skinTemp');
      if (b === null) return null;
      const shown = temperatureRangeIn(b, ctx.units);
      return { low: shown.low, high: shown.high };
    },
    path: '/health/vital/skin-temperature',
  },
  skinTempChange: { of: (d, ctx) => (d.skinTempDeviationC.value === null ? null : temperatureDeltaIn(d.skinTempDeviationC.value, ctx.units)), shape: 'signed2', unit: 'temperature', path: '/health/vital/skin-temperature' },
  offNight: NO_HISTORY('/readiness'),
  normalRange: NO_HISTORY(null),
  sleepScore: { of: (d) => d.sleep.score.value, shape: 'int', unit: 'unit.percent', typical: baseline('sleepScore'), path: '/sleep' },
  asleep: { of: (d) => hours(d.sleep.asleepS), shape: 'hm', unit: null, typical: baseline('asleepH'), path: '/sleep' },
  inBed: { of: (d) => hours(d.sleep.inBedS), shape: 'hm', unit: null, path: '/sleep' },
  sleepNeed: { of: (d) => hours(d.sleep.need.value), shape: 'hm', unit: null, path: '/sleep/need' },
  sleepDebt: { of: (d) => hours(d.sleep.debt.value), shape: 'hm', unit: null, path: '/sleep/need' },
  sleepBank: { of: (d) => hours(d.sleep.bank?.value), shape: 'hm', unit: null, path: '/sleep/need' },
  hoursVsNeed: { of: (d) => hoursVsNeedPct(d), shape: 'int', unit: 'unit.percent', path: '/sleep' },
  consistency: { of: (d) => (d.sleep.consistency.value === null ? null : Math.round(d.sleep.consistency.value)), shape: 'int', unit: 'unit.percent', path: '/sleep' },
  sleepRegularity: { of: (d) => (d.sleep.regularity?.value == null ? null : Math.round(d.sleep.regularity.value)), shape: 'int', unit: null, path: '/sleep' },
  efficiency: { of: (d) => sleepEfficiency(d), shape: 'int', unit: 'unit.percent', path: '/sleep' },
  sleepStress: NO_HISTORY('/sleep'),
  hrDip: { of: (d) => (d.sleep.hrDip?.value == null ? null : Math.round(d.sleep.hrDip.value)), shape: 'int', unit: 'unit.percent', path: '/sleep' },
  eveningHr: NO_HISTORY('/sleep'),
  sleepingHr: NO_HISTORY('/sleep'),
  restorative: { of: (d) => restorativePct(d.sleep.stages?.totals), shape: 'int', unit: 'unit.percent', typical: () => ({ ...RESTORATIVE_TYPICAL }), path: '/sleep' },
  latency: {
    of: (d, ctx) => {
      const s = fallAsleepS(d.sleep.periods) ?? eventsOf(d, ctx)?.latencyS ?? null;
      return s === null ? null : Math.round(s / 60);
    },
    shape: 'int',
    unit: 'lastNight.minUnit',
    path: '/sleep',
  },
  disturbances: { of: (d, ctx) => eventsOf(d, ctx)?.disturbances ?? null, shape: 'int', unit: null, path: '/sleep', extra: 'wakeTimes' },
  stages: {
    of: (d, ctx) => {
      const stage = stageOf(ctx);
      const totals = d.sleep.stages?.totals ?? null;
      return stage === null || totals === null ? null : totals[stage] / HOUR_S;
    },
    shape: 'hm',
    unit: null,
    typical: (days, index, ctx) => {
      const stage = stageOf(ctx);
      const totals = days[index]?.sleep.stages?.totals ?? null;
      if (stage === null || totals === null) return null;
      const range = typicalStageRanges(totals)[stage];
      return { low: range.low / HOUR_S, high: range.high / HOUR_S };
    },
    path: '/sleep',
    extra: 'stageTiming',
  },
  load: { of: (_d, ctx, i) => toDisplayLoadOrNull(shownLoad(ctx.days, i).value), shape: 'int', unit: null, typical: (days, index) => {
    const band = loadBandAt(days, index);
    return band === null ? null : displayLoadRange(band.low, band.high);
  }, path: '/training' },
  loadTarget: NO_HISTORY('/training/target'),
  loadTrend: NO_HISTORY('/training'),
  loadMaxHr: { of: (d) => d.loadMaxHr?.value ?? null, shape: 'int', unit: 'unit.bpm', path: '/training/target' },
  loadDose: NO_HISTORY('/training/target'),
  validMinutes: { of: (d) => d.loadValidMinutes ?? null, shape: 'int', unit: 'lastNight.minUnit', path: '/training/target' },
  workoutTrigger: NO_HISTORY('/training'),
  zones: { of: (d, ctx) => hours(zoneSecondsOf(d, ctx)), shape: 'hm', unit: null, path: '/training', extra: 'zoneSources' },
  hrRecovery: NO_HISTORY('/training'),
  maxHrObserved: NO_HISTORY('/training/target'),
  stress: NO_HISTORY('/health/stress'),
  calories: { of: (d, ctx) => ctx.calories?.(d) ?? null, shape: 'int', unit: 'calories.unit', path: '/training/calories' },
  steps: { of: (d, ctx) => (ctx.steps === undefined ? d.steps : ctx.steps(d)), shape: 'int', unit: null, path: '/training/steps' },
  cadence: NO_HISTORY('/training'),
  wearTime: { of: (d) => hours(d.worn?.value), shape: 'hm', unit: null, path: '/band' },
  level: NO_HISTORY(null),
  bodyAge: NO_HISTORY('/health/body-age'),
  vo2max: NO_HISTORY('/health/vo2max'),
  sessionLoad: NO_HISTORY('/strength'),
  heartRate: { of: (d, ctx) => heartRateOf(d, ctx), shape: 'int', unit: 'unit.bpm', path: '/health/heart-rate' },
  awakeHr: { of: (d) => d.heartRate.awakeAvg ?? null, shape: 'int', unit: 'unit.bpm', path: '/health/heart-rate' },
};

function format(value: number, shape: Shape, language: Language): string {
  switch (shape) {
    case 'int':
      return formatNumber(value, 0, language);
    case 'dec1':
      return formatNumber(value, 1, language);
    case 'signed2':
      return formatSigned(value, 2, language);
    case 'hm':
      return formatHm(value * HOUR_S);
  }
}

function hrefFor(path: Path | null, days: readonly DayRecord[], index: number): Href | null {
  if (path === null) return null;
  const day = days[index];
  if (day === undefined || index === days.length - 1) return path;
  return { pathname: path, params: { day: day.day } };
}

function lastSeven(spec: Spec, days: readonly DayRecord[], index: number, ctx: Context): DetailPoint[] {
  const end = days[index]?.day ?? null;
  return Array.from({ length: LAST_COUNT }, (_, i) => {
    if (end === null) return { day: '', label: '', value: null };
    const day = addDays(end, i - (LAST_COUNT - 1));
    const at = days.findIndex((d) => d.day === day);
    const record = at < 0 ? undefined : days[at];
    const value = record === undefined || spec.of === undefined ? null : spec.of(record, ctx, at);
    return { day, label: formatWeekday(day, ctx.language), value: value !== null && Number.isFinite(value) ? value : null };
  });
}

export function detailFor(term: TermId, days: readonly DayRecord[], index: number, options: DetailOptions = {}): DetailContent {
  const ctx: Context = {
    language: options.language ?? 'en',
    units: options.units ?? 'metric',
    part: options.part,
    epochs: options.epochs ?? new Map(),
    calories: options.calories,
    steps: options.steps,
    days,
  };
  const spec = SPECS[term];
  const termSpec = TERMS[term];
  const day = days[index];
  const raw = day === undefined || spec.of === undefined ? null : spec.of(day, ctx, index);
  const value = raw !== null && Number.isFinite(raw) ? raw : null;
  const last7 = lastSeven(spec, days, index, ctx);
  const band = day === undefined ? null : (spec.typical?.(days, index, ctx) ?? null);
  const shownIn = last7.filter((p): p is DetailPoint & { value: number } => p.value !== null);
  const content: DetailContent = {
    value: value === null ? null : format(value, spec.shape, ctx.language),
    unit: spec.unit,
    last7,
    history: spec.of !== undefined,
    whatItIs: termSpec.body,
    level: termSpec.level,
    href: hrefFor(spec.path, days, index),
  };
  if (spec.extra !== undefined) content.extra = spec.extra;
  if (band !== null) {
    content.band = band;
    content.typical = {
      low: format(band.low, spec.shape, ctx.language),
      high: format(band.high, spec.shape, ctx.language),
      inRange: value === null ? null : value >= band.low && value <= band.high,
      inside: shownIn.filter((p) => p.value >= band.low && p.value <= band.high).length,
      of: shownIn.length,
    };
  }
  return content;
}
