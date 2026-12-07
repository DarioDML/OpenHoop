import type { TranslationKey } from '@/i18n';

import { addDays } from './derived';
import type { Journal } from './journalTrends';

/** The easy days that follow the day of a log; the day of the log is easy too. */
export const FEELING_FIRST_DAYS = 3;

export const FEELING_FIRST_QUESTIONS: readonly { id: string; labelKey: TranslationKey; phraseKey: TranslationKey }[] = [
  { id: 'feeling-ill', labelKey: 'journal.b.feelingIll', phraseKey: 'brief.feeling.feelingIll' },
  { id: 'fever', labelKey: 'journal.b.fever', phraseKey: 'brief.feeling.fever' },
  { id: 'cold-flu', labelKey: 'journal.b.coldFlu', phraseKey: 'brief.feeling.coldFlu' },
  { id: 'injury', labelKey: 'journal.b.injury', phraseKey: 'brief.feeling.injury' },
];

export interface FeelingLogs {
  journal: Journal;
  feelingWellDay: string | null;
}

export const NO_FEELING_LOGS: FeelingLogs = { journal: {}, feelingWellDay: null };

export interface FeelingFirst {
  questionId: string;
  labelKey: TranslationKey;
  phraseKey: TranslationKey;
  day: string;
  daysAgo: number;
}

export function feelingFirst({ journal, feelingWellDay }: FeelingLogs, day: string): FeelingFirst | null {
  for (let back = 0; back <= FEELING_FIRST_DAYS; back++) {
    const logged = addDays(day, -back);
    if (feelingWellDay !== null && day >= feelingWellDay && logged <= feelingWellDay) return null;
    const answers = journal[logged];
    if (answers === undefined) continue;
    for (const question of FEELING_FIRST_QUESTIONS) {
      const answer = answers[question.id];
      if (answer === true || (typeof answer === 'number' && answer > 0)) {
        return { questionId: question.id, labelKey: question.labelKey, phraseKey: question.phraseKey, day: logged, daysAgo: back };
      }
    }
  }
  return null;
}

export function lastEasyDay(feeling: FeelingFirst): string {
  return addDays(feeling.day, FEELING_FIRST_DAYS);
}
