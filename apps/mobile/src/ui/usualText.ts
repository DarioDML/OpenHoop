import type { RangeStatus } from '@/data/derived';
import { partlyMeasuredPct } from '@/data/usual';
import { countKey } from '@/i18n';
import type { TFunction } from '@/i18n/useT';

export interface UsualLimits {
  low: string;
  high: string;
}

/** The one short line under a value: "Usual 47–61", or where it lies outside. */
export function usualLine(t: TFunction, status: RangeStatus, limits: UsualLimits, coverage: number | null = null): string {
  const line = t(`usual.${status}`, { low: limits.low, high: limits.high });
  const partly = partlyMeasuredPct(coverage);
  return partly === null ? line : t('usual.partly', { line, pct: partly });
}

/** The same fact as a full sentence, for the hero of a page and for screen readers. */
export function usualSentence(t: TFunction, status: RangeStatus, limits: UsualLimits): string {
  return t(`usual.sentence.${status}`, { low: limits.low, high: limits.high });
}

export function learningLine(t: TFunction, left: number): string {
  return t(countKey(left, 'usual.learningOne', 'usual.learning'), { count: left });
}
