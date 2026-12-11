import { pad } from '@/data/lookBack/periods';
import { LOOK_BACK, type StoryDay } from '@/data/lookBack/types';
import { countKey } from '@/i18n';
import type { Language } from '@/data/types';
import type { TFunction } from '@/i18n/useT';

import { longDate } from './storyText';

export function yearOf(param: string | undefined, today: string): number {
  return param !== undefined && /^\d{4}$/.test(param) ? Number(param) : Number(today.slice(0, 4));
}

export function storyReady(year: number, today: string): boolean {
  const current = Number(today.slice(0, 4));
  if (year !== current) return year < current;
  return today >= `${year}-${pad(LOOK_BACK.ready.month)}-${pad(LOOK_BACK.ready.day)}`;
}

export type RowKind = 'ready' | 'later' | 'tooFew' | 'off';

export interface RowState {
  kind: RowKind;
  year: number;
}

export function measuredInYear(days: readonly StoryDay[], year: number, today: string): number {
  return days.filter((d) => d.measured && d.day.startsWith(`${year}-`) && d.day <= today).length;
}

export function lookBackRow(days: readonly StoryDay[], today: string, on: boolean): RowState {
  const year = Number(today.slice(0, 4));
  if (!on) return { kind: 'off', year };
  if (storyReady(year, today)) return { kind: measuredInYear(days, year, today) >= LOOK_BACK.minStoryDays ? 'ready' : 'tooFew', year };
  const inJanuary = today <= `${year}-${pad(LOOK_BACK.until.month)}-${pad(LOOK_BACK.until.day)}`;
  if (inJanuary && measuredInYear(days, year - 1, today) >= LOOK_BACK.minStoryDays) return { kind: 'ready', year: year - 1 };
  return { kind: 'later', year };
}

export function readyDate(year: number, language: Language): string {
  return longDate(`${year}-${pad(LOOK_BACK.ready.month)}-${pad(LOOK_BACK.ready.day)}`, language);
}

export function readyDay(language: Language): string {
  return longDate(`2000-${pad(LOOK_BACK.ready.month)}-${pad(LOOK_BACK.ready.day)}`, language);
}

export function finalDate(year: number, language: Language): string {
  return longDate(`${year + 1}-01-01`, language);
}

export function rowSubtitle(t: TFunction, language: Language, row: RowState): string {
  if (row.kind === 'off') return t('lookBack.row.off');
  if (row.kind === 'ready') return t('lookBack.row.ready', { year: row.year });
  if (row.kind === 'later') return t('lookBack.row.later', { year: row.year, date: readyDate(row.year, language) });
  return t('lookBack.row.tooFew', { year: row.year });
}

export function yearStatus(t: TFunction, language: Language, row: RowState, days: number, today: string): string {
  if (row.kind === 'off') return t('lookBack.row.off');
  if (row.kind === 'ready' && row.year < Number(today.slice(0, 4))) return t('lookBack.page.final', { days, final: finalDate(row.year, language) });
  if (row.kind === 'ready') return t('lookBack.page.ready', { days, date: readyDate(row.year, language), final: finalDate(row.year, language) });
  if (row.kind === 'later') return t(countKey(days, 'lookBack.page.laterOne', 'lookBack.page.later'), { days, date: readyDate(row.year, language) });
  return t(countKey(days, 'lookBack.page.tooFewOne', 'lookBack.page.tooFew'), { days, min: LOOK_BACK.minStoryDays });
}
