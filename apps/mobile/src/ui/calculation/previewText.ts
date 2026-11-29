import { dayNumber, type CandidateMetric, type LargestChange, type PreviewSummary } from '@openhoop/core/calculations';

import { PREVIEW_RESOLUTION } from '@/data/calculationChoice';
import { formatLongDay } from '@/data/dailyDerived';
import type { Language, Units } from '@/data/types';
import { countKey, type TranslationKey } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { formatNumber } from '@/lib/format';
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
  maxHr: 1,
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

export function valueText(metric: CandidateMetric, value: number, { language, units }: TextContext): string {
  return formatNumber(metric === 'skinTemp' ? temperatureIn(value, units) : value, DECIMALS[metric], language);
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
      return formatNumber(amount, decimals, language);
  }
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
  const title = t('calc.bands.count', { count: summary.bandChanges, total: summary.pairedDays });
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
