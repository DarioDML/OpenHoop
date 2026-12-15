import { dayNumber, type CandidateMetric, type FirstDiffers, type LargestChange, type PreviewSummary } from '@openhoop/core/calculations';

import { PREVIEW_RESOLUTION } from '@/data/calculationChoice';
import { formatLongDay } from '@/data/dailyDerived';
import type { Language, Units } from '@/data/types';
import { countKey, type TranslationKey } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { formatNumber } from '@/lib/format';
import { scaleLoadDifference, toDisplayLoad } from '@/lib/loadDisplay';
import { temperatureDeltaIn, temperatureIn, temperatureUnit } from '@/lib/units';

export interface TextContext {
  t: TFunction;
  language: Language;
  units: Units;
}

export interface StatText {
  title: string;
  body: string;
}

const DECIMALS: Readonly<Record<CandidateMetric, number>> = {
  hrv: 0,
  restingHr: 0,
  respiratory: 1,
  skinTemp: 2,
  readiness: 0,
  sleepScore: 0,
  maxHr: 0,
  load: 0,
  stages: 0,
};

const BAND_LABEL: Readonly<Record<string, TranslationKey>> = {
  high: 'calc.band.high',
  medium: 'calc.band.medium',
  low: 'calc.band.low',
  above: 'calc.band.above',
  within: 'calc.band.within',
  below: 'calc.band.below',
};

function locale(language: Language): string {
  return language === 'nl' ? 'nl-NL' : 'en-GB';
}

function shownValue(metric: CandidateMetric, value: number, units: Units): number {
  switch (metric) {
    case 'skinTemp':
      return temperatureIn(value, units);
    case 'maxHr':
    case 'load':
      return toDisplayLoad(value);
    default:
      return value;
  }
}

export function valueText(metric: CandidateMetric, value: number, { language, units }: TextContext): string {
  return formatNumber(shownValue(metric, value, units), DECIMALS[metric], language);
}

export function amountText(metric: CandidateMetric, amount: number, { t, language, units }: TextContext): string {
  const decimals = DECIMALS[metric];
  switch (metric) {
    case 'readiness':
    case 'sleepScore': {
      const count = Number(amount.toFixed(0));
      return t(countKey(count, 'calc.unit.pointsOne', 'calc.unit.points'), { count: formatNumber(amount, 0, language) });
    }
    case 'hrv':
      return `${formatNumber(amount, decimals, language)} ${t('unit.ms')}`;
    case 'restingHr':
      return `${formatNumber(amount, decimals, language)} ${t('unit.bpm')}`;
    case 'respiratory':
      return `${formatNumber(amount, decimals, language)} ${t('unit.perMin')}`;
    case 'skinTemp':
      return `${formatNumber(temperatureDeltaIn(amount, units), decimals, language)} ${temperatureUnit(units)}`;
    case 'maxHr':
    case 'load':
      return formatNumber(scaleLoadDifference(amount), decimals, language);
    case 'stages':
      return `${formatNumber(amount, decimals, language)} ${t('unit.percent')}`;
  }
}

export function nightValueText(metric: CandidateMetric, value: number, ctx: TextContext): string {
  const number = valueText(metric, value, ctx);
  switch (metric) {
    case 'hrv':
      return `${number} ${ctx.t('unit.ms')}`;
    case 'restingHr':
      return `${number} ${ctx.t('unit.bpm')}`;
    case 'respiratory':
      return `${number} ${ctx.t('unit.perMin')}`;
    case 'skinTemp':
      return `${number} ${temperatureUnit(ctx.units)}`;
    case 'stages':
      return `${number} ${ctx.t('unit.percent')}`;
    case 'readiness':
    case 'sleepScore':
    case 'maxHr':
    case 'load':
      return number;
  }
}

export function nightLine(metric: CandidateMetric, point: { inUse: number | null; option: number | null }, names: { inUse: string; option: string }, ctx: TextContext): string {
  const part = (name: string, value: number | null): string =>
    value === null ? ctx.t('calc.night.none', { name }) : ctx.t('calc.night.value', { name, value: nightValueText(metric, value, ctx) });
  return ctx.t('calc.night.line', { first: part(names.inUse, point.inUse), second: part(names.option, point.option) });
}

export function noDifferenceText(rule: FirstDiffers, nights: number, { t }: TextContext): string {
  if (rule.kind === 'after-nights' && nights <= rule.nights) return t('calc.noDiff.afterNights', { nights: rule.nights, have: nights });
  if (rule.kind === 'observed-max') return t('calc.noDiff.observedMax');
  return t('calc.noDifference');
}

export function basedOnText(summary: PreviewSummary, { t }: TextContext): string {
  return t(countKey(summary.pairedDays, 'calc.basedOnOne', 'calc.basedOn'), { count: summary.pairedDays });
}

export function averageText(metric: CandidateMetric, summary: PreviewSummary, ctx: TextContext): StatText {
  const resolution = PREVIEW_RESOLUTION[metric];
  const mean = summary.meanDifference ?? 0;
  if (Math.abs(mean) < resolution) return { title: ctx.t('calc.avg.same'), body: ctx.t('calc.avg.sameBody', { amount: amountText(metric, resolution, ctx) }) };
  return { title: ctx.t(mean > 0 ? 'calc.avg.higher' : 'calc.avg.lower', { amount: amountText(metric, Math.abs(mean), ctx) }), body: ctx.t('calc.avg.thanNow') };
}

function bandLabel(t: TFunction, band: string): string {
  const key = BAND_LABEL[band];
  return key === undefined ? band : t(key);
}

export function bandsText(summary: PreviewSummary, { t }: TextContext): StatText {
  const title = t(countKey(summary.pairedDays, 'calc.bands.countOne', 'calc.bands.count'), { count: summary.bandChanges, total: summary.pairedDays });
  if (summary.bandMoves.length === 0) return { title, body: t('calc.bands.none') };
  const body = summary.bandMoves
    .map((move) => t(countKey(move.days, 'calc.bands.moveOne', 'calc.bands.move'), { count: move.days, from: bandLabel(t, move.from), to: bandLabel(t, move.to) }))
    .join(' · ');
  return { title, body };
}

export function largestText(metric: CandidateMetric, largest: LargestChange, ctx: TextContext): StatText {
  return {
    title: `${valueText(metric, largest.inUse, ctx)} → ${valueText(metric, largest.option, ctx)}`,
    body: ctx.t('calc.largest.body', { date: formatLongDay(largest.day, ctx.language), amount: amountText(metric, Math.abs(largest.difference), ctx) }),
  };
}

const DAY_MS = 86_400_000;

export function shiftDay(day: string, days: number): string {
  return new Date((dayNumber(day) + days) * DAY_MS).toISOString().slice(0, 10);
}

export function dayMonth(day: string, language: Language): string {
  const [y, m, d] = day.split('-').map(Number);
  if (y === undefined || m === undefined || d === undefined) return day;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(locale(language), { day: 'numeric', month: 'short', timeZone: 'UTC' }).replace('.', '');
}

export function importedText(epochS: number, language: Language): string {
  return new Date(epochS * 1000).toLocaleDateString(locale(language), { day: 'numeric', month: 'short' }).replace('.', '');
}
