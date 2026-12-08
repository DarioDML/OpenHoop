import type { StressLevel } from '@openhoop/analytics';
import type { DayRecord } from '@openhoop/core';

import { visibleReadiness } from '@/data/derived';
import { STEALTH_METRICS, type StealthMetric } from '@/data/stealth';
import { STRESS_LEVELS, stressForDay } from '@/data/stressDerived';
import { termName, type TermId } from '@/data/termNames';
import type { Language } from '@/data/types';
import { KNOWN_REASONS, reasonKey, translate, type TranslationKey, type TranslationParams } from '@/i18n';

import { formatAgo, formatClock, formatNumber, formatShortDay } from './format';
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
const MAX_TZ_OFFSET_S = 14 * 3_600;
export const SINGLE_OLD_AFTER_S = 2 * 3_600;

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
  latestAt?: number;
  tzOffsetS?: number;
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
    latestAt: Math.round(view.latest.t),
    tzOffsetS: day.tzOffsetS,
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

/** Masks a stored file again when Stealth mode was switched on outside the app, before the app rewrote it. */
export function withStealthMask(file: WidgetFile | null, hidden: readonly StealthMetric[]): WidgetFile | null {
  if (file === null || file.kind !== 'values' || hidden.length === 0) return file;
  const hides = (metric: StealthMetric): boolean => hidden.includes(metric);
  const next: WidgetValues = {
    ...file,
    readiness: masked(file.readiness, hides('readiness')),
    sleep: masked(file.sleep, hides('sleepScore')),
    load: masked(file.load, hides('load')),
    loadTarget: hides('load') ? null : file.loadTarget,
    hidden: STEALTH_METRICS.filter((metric) => hides(metric) || (file.hidden ?? []).includes(metric)),
  };
  if (file.stress !== undefined && hides('stress')) next.stress = { latestScore: null, level: null, highMinutes: 0 };
  return next;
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
  const stress: WidgetStress = { latestScore: score, level: parsedLevel, highMinutes: minutes };
  const { latestAt, tzOffsetS } = value;
  if (typeof latestAt === 'number' && Number.isInteger(latestAt) && latestAt > 0 && typeof tzOffsetS === 'number' && Number.isInteger(tzOffsetS) && Math.abs(tzOffsetS) <= MAX_TZ_OFFSET_S) {
    stress.latestAt = latestAt;
    stress.tzOffsetS = tzOffsetS;
  }
  return stress;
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

export interface WidgetFoot {
  before: string;
  strong: string;
  after: string;
  clock: boolean;
}

export interface WidgetSingle {
  key: 'battery' | 'stress' | 'steps';
  label: string;
  value: string;
  tone: WidgetTone;
  level: { text: string; tone: WidgetTone } | null;
  charging: boolean;
  hidden: boolean;
  foot: WidgetFoot;
  a11y: string;
}

export type WidgetView =
  | { kind: 'message'; title: string; body: string; label: string }
  | {
      kind: 'values';
      scores: [WidgetLine, WidgetLine, WidgetLine];
      vitals: [WidgetLine, WidgetLine];
      battery: WidgetSingle;
      stress: WidgetSingle;
      steps: WidgetSingle;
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
    battery: batterySingle(file.battery, singleAge(file.syncedAt, nowS, t), t, language),
    stress: stressSingle(file.stress, hidden.includes('stress'), nowS, oldDay ? formatShortDay(file.day, language) : null, t, language),
    steps: stepsSingle(file.steps, oldDay ? synced : singleAge(file.syncedAt, nowS, t), t, language),
    age,
    stale,
    label,
    headline,
    loadLine,
  };
}

type Translate = (key: TranslationKey, params?: TranslationParams) => string;

function textFoot(text: string, clock = false): WidgetFoot {
  return { before: text, strong: '', after: '', clock };
}

function footText(foot: WidgetFoot): string {
  return [foot.before, foot.strong, foot.after].filter((part) => part !== '').join(' ');
}

/** The "Synced 5 h ago" line, or null while the last sync is recent enough to leave out. */
function singleAge(syncedAt: number | null, nowS: number, t: Translate): string | null {
  if (syncedAt === null) return t('widget.notSynced');
  return nowS - syncedAt > SINGLE_OLD_AFTER_S ? t('home.syncedShort', { ago: formatAgo(t, nowS, syncedAt) }) : null;
}

function single(key: WidgetSingle['key'], label: string, value: string, tone: WidgetTone, foot: WidgetFoot, extra: Partial<Pick<WidgetSingle, 'level' | 'charging' | 'hidden'>> = {}): WidgetSingle {
  const level = extra.level ?? null;
  const spoken = [label, value === '–' ? null : value, level?.text ?? null].filter((part): part is string => part !== null).join(' ');
  return { key, label, value, tone, level, charging: extra.charging ?? false, hidden: extra.hidden ?? false, foot, a11y: `${spoken}. ${footText(foot)}` };
}

function batterySingle(battery: WidgetBattery | undefined, old: string | null, t: Translate, language: Language): WidgetSingle {
  const label = t('widget.single.band');
  if (battery === undefined || battery.percent === null) return single('battery', label, '–', 'muted', textFoot(t(battery?.charging === true ? 'widget.battery.charging' : 'reason.no-data')));
  const value = `${formatNumber(battery.percent, 0, language)}%`;
  const low = battery.percent < LOW_BATTERY_PERCENT && !battery.charging;
  if (old !== null) return single('battery', label, value, 'muted', textFoot(old, true));
  const foot =
    battery.packPercent !== null
      ? { before: t('widget.single.pack'), strong: `${formatNumber(battery.packPercent, 0, language)}%`, after: '', clock: false }
      : textFoot(t(battery.charging ? 'widget.battery.charging' : 'widget.single.notCharging'));
  return single('battery', label, value, low ? 'warning' : 'text', foot, { charging: battery.charging });
}

const STRESS_TONE: Readonly<Record<StressLevel, WidgetTone>> = { low: 'positive', medium: 'warning', high: 'negative' };

function stressSingle(stress: WidgetStress | undefined, hidden: boolean, nowS: number, oldDay: string | null, t: Translate, language: Language): WidgetSingle {
  const label = termName('stress', t, true);
  if (hidden) {
    const foot = textFoot(t('set.stealthMode'));
    return { ...single('stress', label, t('stealth.hiddenShort'), 'muted', foot, { hidden: true }), a11y: t('stealth.hiddenA11y', { label }) };
  }
  if (stress === undefined || stress.latestScore === null || stress.level === null) return single('stress', label, '–', 'muted', textFoot(t('reason.no-data')));
  const value = formatNumber(stress.latestScore, 1, language);
  const levelText = t(`stress.level.${stress.level}`);
  const from = oldDay ?? (stress.latestAt !== undefined && stress.tzOffsetS !== undefined && nowS - stress.latestAt > SINGLE_OLD_AFTER_S ? formatClock(stress.latestAt, stress.tzOffsetS) : null);
  if (from !== null) return single('stress', label, value, 'muted', textFoot(t('widget.fromDay', { day: from }), true), { level: { text: levelText, tone: 'muted' } });
  const foot = { before: '', strong: t('widget.single.minutes', { minutes: stress.highMinutes }), after: t('widget.single.highToday'), clock: false };
  return single('stress', label, value, 'text', foot, { level: { text: levelText, tone: STRESS_TONE[stress.level] } });
}

function stepsSingle(steps: WidgetSteps | undefined, old: string | null, t: Translate, language: Language): WidgetSingle {
  const label = termName('steps', t, true);
  if (steps === undefined || steps.total === null) return single('steps', label, '–', 'muted', textFoot(t('reason.no-data')));
  const value = formatNumber(steps.total, 0, language);
  if (old !== null) return single('steps', label, value, 'muted', textFoot(old, true));
  const foot =
    steps.briskMinutes === null
      ? textFoot(t('widget.single.noBrisk'))
      : { before: '', strong: t('widget.single.minutes', { minutes: steps.briskMinutes }), after: t('widget.single.brisk'), clock: false };
  return single('steps', label, value, 'text', foot);
}

export const WIDGET_ICONS = {
  battery: 'M8 7V3h8v4M8 17v4h8v-4M6 7h12v10H6z',
  stress: 'M3 12h4l2-5 4 10 2-5h6',
  steps: 'M8 3c2 0 3 2 3 5s-1 5-3 5-3-2-3-5 1-5 3-5zM6 16h4M16 8c2 0 3 2 3 5s-1 5-3 5-3-2-3-5 1-5 3-5zM14 21h4',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7l1-8z',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  eyeOff: 'M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 9 6 9 6a16 16 0 0 1-2.9 3.5M6.6 7.6C4.3 9.2 3 12 3 12s4 6 9 6c1.4 0 2.7-.4 3.9-1M9.9 9.9a3 3 0 0 0 4.2 4.2',
} as const;
export type WidgetIcon = keyof typeof WIDGET_ICONS;

export function iconSvg(icon: WidgetIcon, color: string, size: number, stroke = 2): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24"><path d="${WIDGET_ICONS[icon]}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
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
