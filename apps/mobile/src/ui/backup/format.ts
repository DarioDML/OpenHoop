import type { CopySummary } from '@/data/backup/state';
import type { Language } from '@/data/types';
import type { TranslationKey } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { deviceTzOffsetS, unixToIsoDate } from '@/lib/dates';
import { sizeParts } from '@/ui/manage/storageFormat';

function localeOf(language: Language): string {
  return language === 'nl' ? 'nl-NL' : 'en-GB';
}

/** "15 Nov" for an ISO day. */
export function dayMonth(day: string, language: Language): string {
  const [y, m, d] = day.split('-').map(Number);
  if (y === undefined || m === undefined || d === undefined || Number.isNaN(y + m + d)) return day;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(localeOf(language), { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export function localDayOf(unixS: number): string {
  return unixToIsoDate(unixS, deviceTzOffsetS(new Date(unixS * 1000)));
}

export function copyHeadline(age: number | null): { key: TranslationKey; count?: number } {
  if (age === null) return { key: 'copy.age.none' };
  if (age === 0) return { key: 'copy.age.today' };
  return age === 1 ? { key: 'copy.age.one' } : { key: 'copy.age.many', count: age };
}

export function lastCopyText(lastCopy: CopySummary | null, t: TFunction, language: Language): string {
  return lastCopy === null ? t('copy.row.none') : t('copy.row.last', { date: dayMonth(localDayOf(lastCopy.madeAt), language) });
}

export function sizeText(bytes: number, language: Language): string {
  const { value, unit } = sizeParts(bytes, language);
  return `${value} ${unit}`;
}
