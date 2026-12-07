import type { TranslationKey } from '@/i18n';

import { addDays } from './derived';
import type { Journal } from './journalTrends';

export const FEELING_FIRST_DAYS = 3;

export const FEELING_FIRST_QUESTIONS: readonly { id: string; labelKey: TranslationKey }[] = [
  { id: 'feeling-ill', labelKey: 'journal.b.feelingIll' },
  { id: 'fever', labelKey: 'journal.b.fever' },
  { id: 'cold-flu', labelKey: 'journal.b.coldFlu' },
  { id: 'injury', labelKey: 'journal.b.injury' },
];

export interface FeelingFirst {
  questionId: string;
  labelKey: TranslationKey;
  day: string;
  daysAgo: number;
}

export function feelingFirst(journal: Journal, day: string): FeelingFirst | null {
  for (let back = 0; back < FEELING_FIRST_DAYS; back++) {
    const logged = addDays(day, -back);
    const answers = journal[logged];
    if (answers === undefined) continue;
    for (const question of FEELING_FIRST_QUESTIONS) {
      const answer = answers[question.id];
      if (answer === true || (typeof answer === 'number' && answer > 0)) {
        return { questionId: question.id, labelKey: question.labelKey, day: logged, daysAgo: back };
      }
    }
  }
  return null;
}
