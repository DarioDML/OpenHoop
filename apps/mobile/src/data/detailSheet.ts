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
import { NO_FEELING_LOGS, type FeelingLogs } from './feelingFirst';
import { addDays, baselineAt, rangeStatus, shownLoad, visibleReadiness, type MetricKey, type RangeStatus } from './derived';
import { aimAt, loadBandAt } from './loadDerived';
import { eveningAwakeHr, sleepingAverage } from './nightHeartRate';
import { RESTORATIVE_TYPICAL, fallAsleepS, hoursVsNeedPct, nightEvents, restorativePct, typicalStageRanges, type Range } from './sleepDerived';
import { stressForDay } from './stressDerived';
import { TERMS, type TermId } from './terms';
import type { Language, ParityLevel, Units } from './types';

export type DetailExtra = 'stageTiming' | 'zoneSources' | 'wakeTimes';
export type HeartRateStat = 'min' | 'avg' | 'max';

export type DetailPart = { kind: 'stage'; stage: SleepStage } | { kind: 'zone'; zone: number } | { kind: 'heartRate'; stat: HeartRateStat };

export type RangeKind = 'normal' | 'usual' | 'adults';

export interface DetailTypical {
  low: string;
  high: string;
  inRange: boolean | null;
  status: RangeStatus | null;
  kind: RangeKind;
  targetDiffers: boolean;
  inside: number;
  of: number;
}

export interface DetailPoint {
  day: string;
  label: string;
  value: number | null;
  text: string | null;
}

export interface DetailContent {
  value: string | null;
  number: number | null;
  unit: UnitKey | null;
  typical?: DetailTypical;
  band?: Range;
  last7: DetailPoint[];
  history: boolean;
  chart: 'bars' | 'dots';
  whatItIs: TranslationKey;
  level: ParityLevel | null;
  href: Href | null;
  weekOf: WeekPage | null;
  extra?: DetailExtra;
}

export interface DetailOptions {
  language?: Language;
  units?: Units;
  part?: DetailPart;
  epochs?: ReadonlyMap<string, readonly StageEpochRow[]>;
  calories?: (day: DayRecord) => number | null;
  steps?: (day: DayRecord) => number | null;
  sleepStress?: ReadonlyMap<string, number | null>;
  nightMeanHr?: ReadonlyMap<string, number | null>;
  loadTargetsHidden?: boolean;
  logs?: FeelingLogs;
  current?: number;
}

interface Context {
  language: Language;
  units: Units;
  part: DetailPart | undefined;
  epochs: ReadonlyMap<string, readonly StageEpochRow[]>;
  calories: ((day: DayRecord) => number | null) | undefined;
  steps: ((day: DayRecord) => number | null) | undefined;
  sleepStress: ReadonlyMap<string, number | null>;
  nightMeanHr: ReadonlyMap<string, number | null>;
  loadTargetsHidden: boolean;
  logs: FeelingLogs;
  days: readonly DayRecord[];
}

type Shape = 'int' | 'dec1' | 'signed1' | 'hm';
type TabPath = '/sleep' | '/training' | '/readiness';
type VitalPath = '/health/vital/hrv' | '/health/vital/resting-heart-rate' | '/health/vital/respiratory-rate' | '/health/vital/blood-oxygen' | '/health/vital/skin-temperature';
type DayPath = VitalPath | '/sleep/need' | '/training/target' | '/training/steps' | '/training/calories' | '/health/heart-rate' | '/health/stress';
type PlainPath = '/band' | '/band/readings' | '/health/body-age' | '/health/vo2max' | '/strength';
type Path = TabPath | DayPath | PlainPath;

const PLAIN_PATHS = ['/band', '/band/readings', '/health/body-age', '/health/vo2max', '/strength'] as const;
const WEEK_PAGES = { '/sleep': 'sleep', '/training': 'training', '/readiness': 'readiness' } as const;

export type WeekPage = (typeof WEEK_PAGES)[TabPath];

const isTabPath = (path: Path): path is TabPath => path in WEEK_PAGES;
const isPlainPath = (path: Path): path is PlainPath => PLAIN_PATHS.some((plain) => plain === path);

interface Spec {
  of?: (day: DayRecord, ctx: Context, index: number) => number | null;
  shape: Shape;
  unit: UnitKey | null;
  typical?: (days: readonly DayRecord[], index: number, ctx: Context) => Range | null;
  rangeKind?: RangeKind;
  targetDiffers?: (days: readonly DayRecord[], index: number, band: Range, ctx: Context) => boolean;
  dots?: boolean;
  path: Path | null;
  extra?: DetailExtra;
}

const HOUR_S = 3600;
const LAST_COUNT = 7;

const hours = (seconds: number | null | undefined): number | null => (seconds === null || seconds === undefined ? null : seconds / HOUR_S);

const baseline =
  (key: MetricKey) =>
  (days: readonly DayRecord[], index: number): Range | null => {
    const b = baselineAt(days, index, key);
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
  hrv: { of: (d) => d.hrv.value, shape: 'int', unit: 'unit.ms', typical: baseline('hrv'), dots: true, path: '/health/vital/hrv' },
  hrvTrend: NO_HISTORY('/health/vital/hrv'),
  restingHr: { of: (d) => d.restingHr.value, shape: 'int', unit: 'unit.bpm', typical: baseline('restingHr'), dots: true, path: '/health/vital/resting-heart-rate' },
  respiratoryRate: { of: (d) => d.respiratoryRate.value, shape: 'dec1', unit: 'unit.perMin', typical: baseline('respiratoryRate'), dots: true, path: '/health/vital/respiratory-rate' },
  beatQuality: { of: (d) => (d.hrvBeatsRejected?.value == null ? null : Math.round(d.hrvBeatsRejected.value * 100)), shape: 'int', unit: 'unit.percent', path: '/health/vital/hrv' },
  spo2: { of: (d) => d.spo2.value, shape: 'dec1', unit: 'unit.percent', typical: baseline('spo2'), dots: true, path: '/health/vital/blood-oxygen' },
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
    dots: true,
    path: '/health/vital/skin-temperature',
  },
  skinTempChange: { of: (d, ctx) => (d.skinTempDeviationC.value === null ? null : temperatureDeltaIn(d.skinTempDeviationC.value, ctx.units)), shape: 'signed1', unit: 'temperature', dots: true, path: '/health/vital/skin-temperature' },
  offNight: NO_HISTORY('/readiness'),
  normalRange: NO_HISTORY(null),
  sleepScore: { of: (d) => d.sleep.score.value, shape: 'int', unit: 'unit.percent', path: '/sleep' },
  asleep: { of: (d) => hours(d.sleep.asleepS), shape: 'hm', unit: null, path: '/sleep' },
  inBed: { of: (d) => hours(d.sleep.inBedS), shape: 'hm', unit: null, path: '/sleep' },
  sleepNeed: { of: (d) => hours(d.sleep.need.value), shape: 'hm', unit: null, path: '/sleep/need' },
  sleepDebt: { of: (d) => hours(d.sleep.debt.value), shape: 'hm', unit: null, path: '/sleep/need' },
  sleepBank: { of: (d) => hours(d.sleep.bank?.value), shape: 'hm', unit: null, path: '/sleep/need' },
  hoursVsNeed: { of: (d) => hoursVsNeedPct(d), shape: 'int', unit: 'unit.percent', path: '/sleep' },
  consistency: { of: (d) => (d.sleep.consistency.value === null ? null : Math.round(d.sleep.consistency.value)), shape: 'int', unit: 'unit.percent', path: '/sleep' },
  sleepRegularity: { of: (d) => (d.sleep.regularity?.value == null ? null : Math.round(d.sleep.regularity.value)), shape: 'int', unit: null, path: '/sleep' },
  efficiency: { of: (d) => sleepEfficiency(d), shape: 'int', unit: 'unit.percent', path: '/sleep' },
  sleepStress: { of: (d, ctx) => ctx.sleepStress.get(d.day) ?? null, shape: 'int', unit: 'unit.percent', path: '/sleep' },
  hrDip: { of: (d) => (d.sleep.hrDip?.value == null ? null : Math.round(d.sleep.hrDip.value)), shape: 'int', unit: 'unit.percent', path: '/sleep' },
  eveningHr: { of: (d, ctx) => eveningAwakeHr(ctx.days, d), shape: 'int', unit: 'unit.bpm', dots: true, path: '/sleep' },
  sleepingHr: { of: (d, ctx) => sleepingAverage(eveningAwakeHr(ctx.days, d), d.sleep.hrDip?.value ?? null, ctx.nightMeanHr.get(d.day) ?? null), shape: 'int', unit: 'unit.bpm', dots: true, path: '/sleep' },
  restorative: { of: (d) => restorativePct(d.sleep.stages?.totals), shape: 'int', unit: 'unit.percent', typical: () => ({ ...RESTORATIVE_TYPICAL }), rangeKind: 'adults', path: '/sleep' },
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
    rangeKind: 'adults',
    path: '/sleep',
    extra: 'stageTiming',
  },
  load: {
    of: (_d, ctx, i) => toDisplayLoadOrNull(shownLoad(ctx.days, i).value),
    shape: 'int',
    unit: null,
    typical: (days, index, ctx) => {
      const band = ctx.loadTargetsHidden ? null : loadBandAt(days, index);
      return band === null ? null : displayLoadRange(band.low, band.high);
    },
    rangeKind: 'usual',
    targetDiffers: (days, index, band, ctx) => {
      const aim = aimAt(days, index, ctx.logs);
      if (aim === null) return false;
      const target = displayLoadRange(aim.low, aim.high);
      return target.low !== band.low || target.high !== band.high;
    },
    path: '/training',
  },
  loadTarget: NO_HISTORY('/training/target'),
  easyDay: NO_HISTORY('/training/target'),
  loadTrend: NO_HISTORY('/training'),
  loadMaxHr: { of: (d) => d.loadMaxHr?.value ?? null, shape: 'int', unit: 'unit.bpm', path: '/training/target' },
  loadDose: { of: (d) => d.loadDose?.value ?? null, shape: 'int', unit: null, path: '/training/target' },
  validMinutes: { of: (d) => d.loadValidMinutes ?? null, shape: 'int', unit: 'lastNight.minUnit', path: '/training/target' },
  workoutTrigger: NO_HISTORY('/training'),
  zones: { of: (d, ctx) => hours(zoneSecondsOf(d, ctx)), shape: 'hm', unit: null, path: '/training', extra: 'zoneSources' },
  hrRecovery: NO_HISTORY('/training'),
  maxHrObserved: NO_HISTORY('/training/target'),
  stress: { of: (d) => stressForDay(d).latest?.score ?? null, shape: 'dec1', unit: null, path: '/health/stress' },
  calories: { of: (d, ctx) => ctx.calories?.(d) ?? null, shape: 'int', unit: 'calories.unit', path: '/training/calories' },
  steps: { of: (d, ctx) => (ctx.steps === undefined ? d.steps : ctx.steps(d)), shape: 'int', unit: null, path: '/training/steps' },
  cadence: NO_HISTORY('/training'),
  movingMinutes: { of: (d) => d.moving?.minutes ?? null, shape: 'int', unit: 'cadence.minutes', path: '/training/steps' },
  wearTime: { of: (d) => hours(d.worn?.value), shape: 'hm', unit: null, path: '/band/readings' },
  level: NO_HISTORY(null),
  setAside: NO_HISTORY(null),
  coachProfile: NO_HISTORY(null),
  coachCorrection: NO_HISTORY(null),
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
    case 'signed1':
      return formatSigned(value, 1, language);
    case 'hm':
      return formatHm(value * HOUR_S);
  }
}

/** A term that lives on a tab links to that tab at Week, its longer history; any other term links to its own page. */
function hrefFor(path: Path | null, days: readonly DayRecord[], index: number): Href | null {
  if (path === null || isPlainPath(path)) return path;
  const day = index === days.length - 1 ? undefined : days[index]?.day;
  if (isTabPath(path)) return day === undefined ? `${path}?range=week` : `${path}?range=week&day=${day}`;
  return day === undefined ? path : `${path}?day=${day}`;
}

/** A fixed adult range scales with each night, so every night is held to its own; a personal baseline is the viewed day's. */
function insideOwnRange(point: DetailPoint & { value: number }, spec: Spec, band: Range, days: readonly DayRecord[], ctx: Context): boolean {
  const own = spec.rangeKind === 'adults' ? (spec.typical?.(days, days.findIndex((d) => d.day === point.day), ctx) ?? band) : band;
  return point.value >= own.low && point.value <= own.high;
}

function lastSeven(spec: Spec, days: readonly DayRecord[], index: number, ctx: Context, current: number | null): DetailPoint[] {
  const end = days[index]?.day ?? null;
  return Array.from({ length: LAST_COUNT }, (_, i) => {
    if (end === null) return { day: '', label: '', value: null, text: null };
    const day = addDays(end, i - (LAST_COUNT - 1));
    const at = days.findIndex((d) => d.day === day);
    const record = at < 0 ? undefined : days[at];
    const stored = record === undefined || spec.of === undefined ? null : spec.of(record, ctx, at);
    const value = at === index && current !== null ? current : stored;
    const shown = value !== null && Number.isFinite(value) ? value : null;
    return { day, label: formatWeekday(day, ctx.language), value: shown, text: shown === null ? null : format(shown, spec.shape, ctx.language) };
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
    sleepStress: options.sleepStress ?? new Map(),
    nightMeanHr: options.nightMeanHr ?? new Map(),
    loadTargetsHidden: options.loadTargetsHidden ?? false,
    logs: options.logs ?? NO_FEELING_LOGS,
    days,
  };
  const spec = SPECS[term];
  const termSpec = TERMS[term];
  const day = days[index];
  const raw = options.current ?? (day === undefined || spec.of === undefined ? null : spec.of(day, ctx, index));
  const value = raw !== null && Number.isFinite(raw) ? raw : null;
  const last7 = lastSeven(spec, days, index, ctx, options.current ?? null);
  const band = day === undefined ? null : (spec.typical?.(days, index, ctx) ?? null);
  const shownIn = last7.filter((p): p is DetailPoint & { value: number } => p.value !== null);
  const content: DetailContent = {
    value: value === null ? null : format(value, spec.shape, ctx.language),
    number: value,
    unit: spec.unit,
    last7,
    history: spec.of !== undefined,
    chart: spec.dots === true ? 'dots' : 'bars',
    whatItIs: termSpec.body,
    level: termSpec.level,
    href: hrefFor(spec.path, days, index),
    weekOf: spec.path !== null && isTabPath(spec.path) ? WEEK_PAGES[spec.path] : null,
  };
  if (spec.extra !== undefined) content.extra = spec.extra;
  if (band !== null) {
    content.band = band;
    content.typical = {
      low: format(band.low, spec.shape, ctx.language),
      high: format(band.high, spec.shape, ctx.language),
      inRange: value === null ? null : value >= band.low && value <= band.high,
      status: rangeStatus(value, { ...band, mean: 0, count: 0 }),
      kind: spec.rangeKind ?? 'normal',
      targetDiffers: spec.targetDiffers?.(days, index, band, ctx) ?? false,
      inside: shownIn.filter((p) => insideOwnRange(p, spec, band, days, ctx)).length,
      of: shownIn.length,
    };
  }
  return content;
}
