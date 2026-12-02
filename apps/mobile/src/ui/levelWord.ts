import type { ParityLevel } from '@/data/types';
import type { TFunction } from '@/i18n/useT';

/** The level as a word. The letter itself shows on the number sheet, in reports and on the accuracy pages. */
export function levelWord(t: TFunction, level: ParityLevel): string {
  return t(`level.word.${level}`);
}

export function spokenParts(parts: ReadonlyArray<string | null | undefined>): string {
  return parts.filter((part): part is string => part !== null && part !== undefined && part !== '').join('. ');
}
