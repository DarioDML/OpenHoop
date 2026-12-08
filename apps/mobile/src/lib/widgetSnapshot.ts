import type { StressLevel } from '@openhoop/analytics';
import type { DayRecord } from '@openhoop/core';

import { visibleReadiness } from '@/data/derived';
import { STEALTH_METRICS, type StealthMetric } from '@/data/stealth';
import { STRESS_LEVELS, stressForDay } from '@/data/stressDerived';
import { termName, type TermId } from '@/data/termNames';
import type { Language } from '@/data/types';
import { KNOWN_REASONS, reasonKey, translate, type TranslationKey, type TranslationParams } from '@/i18n';

import { formatAgo, formatNumber, formatShortDay } from './format';
import { displayLoadRange, formatLoad } from './loadDisplay';

export const WIDGET_NAMES = ['OpenHoopScores', 'OpenHoopOverview', 'OpenHoopReadiness', 'OpenHoopRings', 'OpenHoopDay', 'OpenHoopBattery', 'OpenHoopStress', 'OpenHoopSteps'] as const;
export type WidgetName = (typeof WIDGET_NAMES)[number];

const VERSION = 1;
export const STALE_AFTER_S = 24 * 3_600;
const HIDDEN = 'hidden';
const REASONS: readonly string[] = [...KNOWN_REASONS, 'unknown', HIDDEN];
export const LOW_BATTERY_PERCENT = 15;
const MAX_STRESS = 3;
const MAX_STEPS = 1_000_000;
const DAY_MINUTES = 1_440;

export interface WidgetMetric {
  value: number | null;
  reason: string | null;
}

export interface WidgetRange {
  low: number;
  high: number;
}

export interface WidgetBattery {
  percent: number | null;
  charging: boolean;
  packPercent: number | null;
}

export interface WidgetStress {
  latestScore: number | null;
  level: StressLevel | null;
  highMinutes: number;
}

export interface WidgetSteps {
  total: number | null;
  briskMinutes: number | null;
}

export interface WidgetValues {
  v: typeof VERSION;
  kind: 'values';
  language: Language;
  day: string;
  syncedAt: number | null;
  readiness: WidgetMetric;
  calibrating: boolean;
  nightsLeft: number | null;
  sleep: WidgetMetric;
  load: WidgetMetric;
  restingHr: WidgetMetric;
  hrv: WidgetMetric;
  loadTarget: WidgetRange | null;
  battery?: WidgetBattery;
  stress?: WidgetStress;
  steps?: WidgetSteps;
  hidden?: StealthMetric[];
}

export interface WidgetNotice {
  v: typeof VERSION;
  kind: 'off' | 'empty';
  language: Language;
}

export type WidgetFile = WidgetValues | WidgetNotice;

export interface WidgetInput {
  enabled: boolean;
  day: DayRecord | undefined;
  syncedAt: number | null;
  language: Language;
  readinessNightsLeft: number | null;
  loadTarget?: WidgetRange | null;
  battery?: WidgetBattery | null;
  hidden?: readonly StealthMetric[];
}

function metric(derived: { value: number | null; reason: string | null }, decimals: number): WidgetMetric {
  if (derived.value !== null && Number.isFinite(derived.value)) {
    const factor = 10 ** decimals;
    return { value: Math.round(derived.value * factor) / factor, reason: null };
  }
  const reason = derived.reason === null ? 'no-data' : REASONS.includes(derived.reason) ? derived.reason : 'unknown';
  return { value: null, reason };
}

function range(target: WidgetRange | null | undefined): WidgetRange | null {
  if (target === null || target === undefined || !Number.isFinite(target.low) || !Number.isFinite(target.high)) return null;
  const low = Math.max(0, target.low);
  const high = Math.min(21, target.high);
  return low <= high ? { low, high } : null;
}

function percentOrNull(value: number | null): number | null {
  return value !== null && Number.isFinite(value) && value >= 0 && value <= 100 ? Math.round(value) : null;
}

function wholeOrNull(value: number | null | undefined, max: number): number | null {
  return value !== null && value !== undefined && Number.isFinite(value) && value >= 0 && value <= max ? Math.round(value) : null;
}

function batteryOf(battery: WidgetBattery | null | undefined): WidgetBattery {
  if (battery === null || battery === undefined) return { percent: null, charging: false, packPercent: null };
  return { percent: percentOrNull(battery.percent), charging: battery.charging, packPercent: percentOrNull(battery.packPercent) };
}

function stressOf(day: DayRecord, hidden: boolean): WidgetStress {
  const view = stressForDay(day);
  if (hidden || view.latest === null || !Number.isFinite(view.latest.score)) return { latestScore: null, level: null, highMinutes: 0 };
  return {
    latestScore: Math.round(Math.max(0, Math.min(MAX_STRESS, view.latest.score)) * 10) / 10,
    level: view.latest.level,
    highMinutes: wholeOrNull(view.seconds.high / 60, DAY_MINUTES) ?? 0,
  };
}

function stepsOf(day: DayRecord): WidgetSteps {
  return { total: wholeOrNull(day.steps, MAX_STEPS), briskMinutes: wholeOrNull(day.cadence?.briskMin, DAY_MINUTES) };
}

function masked(entry: WidgetMetric, hidden: boolean): WidgetMetric {
  return hidden ? { value: null, reason: HIDDEN } : entry;
}

export function buildWidgetFile({ enabled, day, syncedAt, language, readinessNightsLeft, loadTarget, battery, hidden = [] }: WidgetInput): WidgetFile {
  if (!enabled) return { v: VERSION, kind: 'off', language };
  if (day === undefined) return { v: VERSION, kind: 'empty', language };
  const hides = (metric: StealthMetric): boolean => hidden.includes(metric);
  return {
    v: VERSION,
    kind: 'values',
    language,
    day: day.day,
    syncedAt,
    readiness: masked(metric(visibleReadiness(day), 0), hides('readiness')),
    calibrating: day.readinessCalibrating,
    nightsLeft: readinessNightsLeft,
    sleep: masked(metric(day.sleep.score, 0), hides('sleepScore')),
    load: masked(metric(day.load, 4), hides('load')),
    restingHr: metric(day.restingHr, 0),
    hrv: metric(day.hrv, 0),
    loadTarget: hides('load') ? null : range(loadTarget),
    battery: batteryOf(battery),
    stress: stressOf(day, hides('stress')),
    steps: stepsOf(day),
    hidden: STEALTH_METRICS.filter(hides),
  };
}

export function serializeWidgetFile(file: WidgetFile): string {
  return JSON.stringify(file);
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

function isRecord(value: Json | undefined): value is { [key: string]: Json } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseLanguage(value: Json | undefined): Language | null {
  return value === 'en' || value === 'nl' ? value : null;
}

function parseMetric(value: Json | undefined, max: number): WidgetMetric | null {
  if (!isRecord(value)) return null;
  const { value: number, reason } = value;
  if (typeof number === 'number' && Number.isFinite(number) && number >= 0 && number <= max && reason === null) return { value: number, reason: null };
  if (number === null && typeof reason === 'string' && REASONS.includes(reason)) return { value: null, reason };
  return null;
}

function parseRange(value: Json | undefined): WidgetRange | null | undefined {
  if (value === undefined || value === null) return null;
  if (!isRecord(value)) return undefined;
  const { low, high } = value;
  if (typeof low !== 'number' || typeof high !== 'number' || !Number.isFinite(low) || !Number.isFinite(high) || low < 0 || high > 21 || low > high) return undefined;
  return { low, high };
}

function parsePercent(value: Json | undefined): number | null | undefined {
  if (value === null) return null;
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100 ? value : undefined;
}

function parseWhole(value: Json | undefined, max: number): number | null | undefined {
  if (value === null) return null;
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max ? value : undefined;
}

function parseBattery(value: Json | undefined): WidgetBattery | undefined {
  if (!isRecord(value) || typeof value.charging !== 'boolean') return undefined;
  const percent = parsePercent(value.percent);
  const packPercent = parsePercent(value.packPercent);
  if (percent === undefined || packPercent === undefined) return undefined;
  return { percent, charging: value.charging, packPercent };
}

function parseStress(value: Json | undefined): WidgetStress | undefined {
  if (!isRecord(value)) return undefined;
  const { latestScore, level, highMinutes } = value;
  const score = latestScore === null ? null : typeof latestScore === 'number' && Number.isFinite(latestScore) && latestScore >= 0 && latestScore <= MAX_STRESS ? latestScore : undefined;
  const parsedLevel = level === null ? null : STRESS_LEVELS.find((candidate) => candidate === level);
  const minutes = parseWhole(highMinutes, DAY_MINUTES);
  if (score === undefined || parsedLevel === undefined || minutes === undefined || minutes === null) return undefined;
  if ((score === null) !== (parsedLevel === null)) return undefined;
  return { latestScore: score, level: parsedLevel, highMinutes: minutes };
}

function parseSteps(value: Json | undefined): WidgetSteps | undefined {
  if (!isRecord(value)) return undefined;
  const total = parseWhole(value.total, MAX_STEPS);
  const briskMinutes = parseWhole(value.briskMinutes, DAY_MINUTES);
  if (total === undefined || briskMinutes === undefined) return undefined;
  return { total, briskMinutes };
}

function parseHidden(value: Json | undefined): StealthMetric[] {
  if (!Array.isArray(value)) return [];
  return STEALTH_METRICS.filter((metric) => value.includes(metric));
}

function parseNightsLeft(value: Json | undefined): number | null | undefined {
  if (value === undefined || value === null) return null;
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;
}

export function parseWidgetFile(raw: string | null): WidgetFile | null {
  if (raw === null || raw === '') return null;
  let parsed: Json;
  try {
    parsed = JSON.parse(raw) as Json;
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.v !== VERSION) return null;
  const language = parseLanguage(parsed.language);
  if (language === null) return null;
  if (parsed.kind === 'off' || parsed.kind === 'empty') return { v: VERSION, kind: parsed.kind, language };
  if (parsed.kind !== 'values') return null;
  const { day, syncedAt, calibrating } = parsed;
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  if (syncedAt !== null && (typeof syncedAt !== 'number' || !Number.isInteger(syncedAt) || syncedAt < 0)) return null;
  if (typeof calibrating !== 'boolean') return null;
  const nightsLeft = parseNightsLeft(parsed.nightsLeft);
  if (nightsLeft === undefined) return null;
  const readiness = parseMetric(parsed.readiness, 100);
  const sleep = parseMetric(parsed.sleep, 100);
  const load = parseMetric(parsed.load, 21);
  const restingHr = parseMetric(parsed.restingHr, 250);
  const hrv = parseMetric(parsed.hrv, 500);
  if (readiness === null || sleep === null || load === null || restingHr === null || hrv === null) return null;
  const loadTarget = parseRange(parsed.loadTarget);
  if (loadTarget === undefined) return null;
  const file: WidgetValues = { v: VERSION, kind: 'values', language, day, syncedAt, readiness, calibrating, nightsLeft, sleep, load, restingHr, hrv, loadTarget };
  const battery = parseBattery(parsed.battery);
  const stress = parseStress(parsed.stress);
  const steps = parseSteps(parsed.steps);
  if (battery !== undefined) file.battery = battery;
  if (stress !== undefined) file.stress = stress;
  if (steps !== undefined) file.steps = steps;
  if (parsed.hidden !== undefined) file.hidden = parseHidden(parsed.hidden);
  return file;
}

export type WidgetTone = 'text' | 'muted' | 'warning' | 'positive' | 'negative' | 'sleep' | 'load' | 'readinessHigh' | 'readinessMid' | 'readinessLow';

export interface WidgetLine {
  key: 'readiness' | 'sleep' | 'load' | 'restingHr' | 'hrv' | 'battery' | 'stress' | 'steps';
  label: string;
  value: string;
  note: string | null;
  tone: WidgetTone;
  fraction: number | null;
}

export type WidgetView =
  | { kind: 'message'; title: string; body: string; label: string }
  | {
      kind: 'values';
      scores: [WidgetLine, WidgetLine, WidgetLine];
      vitals: [WidgetLine, WidgetLine];
      battery: WidgetLine;
      stress: WidgetLine;
      steps: WidgetLine;
      age: string;
      stale: boolean;
      label: string;
      headline: string;
      loadLine: string;
    };

function readinessTone({ value }: WidgetMetric, calibrating: boolean): WidgetTone {
  if (value === null || calibrating) return 'muted';
  if (value >= 67) return 'readinessHigh';
  if (value >= 34) return 'readinessMid';
  return 'readinessLow';
}

export interface ViewContext {
  nowS: number;
  today: string;
  fallbackLanguage: Language;
}

export function widgetView(file: WidgetFile | null, { nowS, today, fallbackLanguage }: ViewContext): WidgetView {
  const language = file?.language ?? fallbackLanguage;
  const t = (key: TranslationKey, params?: TranslationParams): string => translate(language, key, params);
  const label = t('widget.open');
  if (file === null) return { kind: 'message', title: t('widget.missingTitle'), body: t('widget.missingBody'), label };
  if (file.kind !== 'values') {
    return file.kind === 'off'
      ? { kind: 'message', title: t('widget.offTitle'), body: t('widget.offBody'), label }
      : { kind: 'message', title: t('widget.emptyTitle'), body: t('widget.emptyBody'), label };
  }

  const hiddenNote = t('stealth.hiddenShort');
  const reason = (entry: WidgetMetric): string | null => (entry.value === null ? (entry.reason === HIDDEN ? hiddenNote : t(reasonKey(entry.reason))) : null);
  const show = (entry: WidgetMetric, decimals: number, unit: string): string => (entry.value === null ? '–' : `${formatNumber(entry.value, decimals, language)}${unit}`);
  const line = (
    key: WidgetLine['key'],
    term: TermId,
    entry: WidgetMetric,
    decimals: number,
    unit: string,
    tone: WidgetTone,
    max: number | null = null,
  ): WidgetLine => ({
    key,
    label: termName(term, t, true),
    value: show(entry, decimals, unit),
    note: reason(entry),
    tone: entry.value === null ? 'muted' : tone,
    fraction: entry.value === null || max === null ? null : Math.max(0, Math.min(1, entry.value / max)),
  });

  const readinessLine = line('readiness', 'readiness', file.readiness, 0, '%', readinessTone(file.readiness, file.calibrating), 100);
  if (file.calibrating && file.readiness.reason !== HIDDEN) {
    readinessLine.value = '–';
    readinessLine.tone = 'muted';
    readinessLine.fraction = null;
    if (file.nightsLeft !== null) readinessLine.note = file.nightsLeft === 1 ? t('widget.nightsLeftOne') : t('widget.nightsLeft', { count: file.nightsLeft });
    else readinessLine.note = t('reason.needs-history');
  }
  const sleep = line('sleep', 'sleepScore', file.sleep, 0, '%', 'sleep', 100);
  const load = { ...line('load', 'load', file.load, 0, '', 'load', 21), value: formatLoad(file.load.value, language) };
  const restingHr = line('restingHr', 'restingHr', file.restingHr, 0, ` ${t('unit.bpm')}`, 'text');
  const hrv = line('hrv', 'hrv', file.hrv, 0, ` ${t('unit.ms')}`, 'text');

  const synced = file.syncedAt === null ? t('widget.notSynced') : t('home.syncedShort', { ago: formatAgo(t, nowS, file.syncedAt) });
  const oldDay = file.day !== today;
  const stale = oldDay || file.syncedAt === null || nowS - file.syncedAt > STALE_AFTER_S;
  const age = oldDay ? `${t('widget.fromDay', { day: formatShortDay(file.day, language) })} · ${synced}` : synced;
  const tone = readinessLine.tone;
  const headline =
    file.readiness.reason === HIDDEN
      ? t('widget.day.hidden')
      : readinessLine.fraction === null
      ? t('widget.day.unknown')
      : tone === 'readinessHigh'
        ? t('widget.day.high')
        : tone === 'readinessLow'
          ? t('widget.day.low')
          : t('widget.day.medium');
  const target = file.loadTarget === null ? null : displayLoadRange(file.loadTarget.low, file.loadTarget.high);
  const loadLine =
    file.load.value === null
      ? `${load.label} ${load.note ?? '–'}`
      : target === null
        ? `${load.label} ${load.value}`
        : t('widget.day.loadOf', { label: load.label, value: load.value, low: target.low, high: target.high });
  const hidden = file.hidden ?? [];
  return {
    kind: 'values',
    scores: [readinessLine, sleep, load],
    vitals: [restingHr, hrv],
    battery: batteryLine(file.battery, t, language),
    stress: stressLine(file.stress, hidden.includes('stress'), t, language),
    steps: stepsLine(file.steps, t, language),
    age,
    stale,
    label,
    headline,
    loadLine,
  };
}

type Translate = (key: TranslationKey, params?: TranslationParams) => string;

function missingLine(key: WidgetLine['key'], label: string, note: string): WidgetLine {
  return { key, label, value: '–', note, tone: 'muted', fraction: null };
}

function batteryLine(battery: WidgetBattery | undefined, t: Translate, language: Language): WidgetLine {
  const label = t('widget.battery.label');
  if (battery === undefined || battery.percent === null) return missingLine('battery', label, t(battery?.charging === true ? 'widget.battery.charging' : 'reason.no-data'));
  const low = battery.percent < LOW_BATTERY_PERCENT && !battery.charging;
  const note = battery.charging
    ? t('widget.battery.charging')
    : battery.packPercent === null
      ? null
      : t('widget.battery.pack', { value: `${formatNumber(battery.packPercent, 0, language)}%` });
  return { key: 'battery', label, value: `${formatNumber(battery.percent, 0, language)}%`, note, tone: low ? 'warning' : 'text', fraction: battery.percent / 100 };
}

const STRESS_TONE: Readonly<Record<StressLevel, WidgetTone>> = { low: 'positive', medium: 'warning', high: 'negative' };

function stressLine(stress: WidgetStress | undefined, hidden: boolean, t: Translate, language: Language): WidgetLine {
  const label = termName('stress', t, true);
  if (hidden) return missingLine('stress', label, t('stealth.hiddenShort'));
  if (stress === undefined || stress.latestScore === null || stress.level === null) return missingLine('stress', label, t('reason.no-data'));
  const levelWord = t(`stress.level.${stress.level}`);
  const note = stress.highMinutes > 0 ? `${levelWord} · ${t('widget.stress.high', { minutes: stress.highMinutes })}` : levelWord;
  return { key: 'stress', label, value: formatNumber(stress.latestScore, 1, language), note, tone: STRESS_TONE[stress.level], fraction: stress.latestScore / MAX_STRESS };
}

function stepsLine(steps: WidgetSteps | undefined, t: Translate, language: Language): WidgetLine {
  const label = termName('steps', t, true);
  if (steps === undefined || steps.total === null) return missingLine('steps', label, t('reason.no-data'));
  const note = steps.briskMinutes === null ? null : t('widget.steps.brisk', { minutes: steps.briskMinutes });
  return { key: 'steps', label, value: formatNumber(steps.total, 0, language), note, tone: 'text', fraction: null };
}

export function ringSvg(fraction: number | null, color: string, track: string, size = 64, stroke = 6): string {
  const radius = (size - stroke) / 2;
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;
  const shown = fraction === null ? 0 : Math.max(0, Math.min(1, fraction));
  const arc =
    shown > 0
      ? `<circle cx="${center}" cy="${center}" r="${radius.toFixed(2)}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${(circumference * shown).toFixed(2)} ${circumference.toFixed(2)}" transform="rotate(-90 ${center} ${center})"/>`
      : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${center}" cy="${center}" r="${radius.toFixed(2)}" fill="none" stroke="${track}" stroke-width="${stroke}"/>${arc}</svg>`;
}
