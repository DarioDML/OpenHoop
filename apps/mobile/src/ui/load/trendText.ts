import type { ActivityType } from '@/data/activityDerived';
import type { Language } from '@/data/types';
import type { TranslationKey } from '@/i18n';

function utcDate(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
}

function locale(language: Language): string {
  return language === 'nl' ? 'nl-NL' : 'en-GB';
}

export function dayMonth(day: string, language: Language): string {
  return utcDate(day).toLocaleDateString(locale(language), { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export function monthName(day: string, language: Language): string {
  return utcDate(day).toLocaleDateString(locale(language), { month: 'long', timeZone: 'UTC' });
}

export function nounKey(type: ActivityType): TranslationKey {
  return `hrr.noun.${type}`;
}
