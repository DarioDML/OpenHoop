import type { DayRecord } from '@openhoop/core';
import type { Href } from 'expo-router';

import { addDays, baselineAt, percentFromBaseline, rangeStatus, visibleReadiness } from '@/data/derived';
import { aimAt } from '@/data/loadDerived';
import { FEELING_FIRST_DAYS, feelingFirst, type FeelingFirst, type FeelingLogs } from '@/data/feelingFirst';
import { isWatchedHabit } from '@/data/eveningReview';
import type { EventStatus } from '@/data/event';
import { compareBehaviour } from '@/data/healthDerived';
import { activeQuestions } from '@/data/journalQuestions';
import type { StealthMetric } from '@/data/stealth';
import type { JournalAnswer } from '@/data/userData';
import { countKey, type TranslationKey } from '@/i18n';
import { readinessNightsLeft } from '@/data/progress';
import { formatHm, formatLongDay, formatMinutes, planBedtime } from '@/data/dailyDerived';
import { tonightNeedS } from '@/data/sleepDerived';
import type { TFunction } from '@/i18n/useT';
import { readinessBand } from '@/ui/theme';
import { formatDuration, formatNumber } from '@/lib/format';
import { formatLoad } from '@/lib/loadDisplay';
import type { Language } from '@/data/types';

export interface BriefLine {
  id: string;
  text: string;
}

export interface Bedtime {
  bed: string;
  wake: string;
  need: string;
}

export const EVENING_HOUR = 18;

export const BRIEF_SLOTS = ['morning', 'evening'] as const;
export type BriefSlot = (typeof BRIEF_SLOTS)[number];

export function isBriefSlot(value: string | null): value is BriefSlot {
  return BRIEF_SLOTS.some((slot) => slot === value);
}

export function briefSlot(now: Date, isToday: boolean): BriefSlot {
  return isToday && now.getHours() >= EVENING_HOUR ? 'evening' : 'morning';
}

export function tonightBedtime(days: readonly DayRecord[], index: number, wake: number | null = null): Bedtime | null {
  const day = days[index];
  const need = tonightNeedS(days, index);
  if (!day || need === null) return null;
  const plan = planBedtime(days, index, need, wake);
  if (!plan) return null;
  return { bed: formatMinutes(plan.bedMinutes), wake: formatMinutes(plan.wakeMinutes), need: formatHm(need) };
}

function eventLine(t: TFunction, status: EventStatus): string | null {
  if (status.kind !== 'upcoming') return null;
  const { name } = status.event;
  if (status.daysLeft === 0) return t('brief.event.today', { name });
  return t(countKey(status.daysLeft, 'brief.event.dayOne', 'brief.event.days'), { count: status.daysLeft, name });
}

export function briefLines(
  t: TFunction,
  language: Language,
  days: readonly DayRecord[],
  index: number,
  event: EventStatus = { kind: 'none' },
  hidden: readonly StealthMetric[] = [],
  wake: number | null = null,
): BriefLine[] {
  const day = days[index];
  if (!day) return [];
  const lines: BriefLine[] = [];

  const readiness = visibleReadiness(day).value;
  const band = readinessBand(readiness);
  const nightsLeft = readinessNightsLeft(days, index);
  if (hidden.includes('readiness')) {
    lines.push({ id: 'readiness', text: t('brief.readinessStealth') });
  } else if (readiness !== null && band !== null) {
    lines.push({ id: 'readiness', text: t('brief.readiness', { band: t(`readiness.${band}`), value: Math.round(readiness) }) });
  } else if (nightsLeft !== null) {
    lines.push({ id: 'readiness', text: nightsLeft === 1 ? t('brief.readinessHiddenOne') : t('brief.readinessHidden', { count: nightsLeft }) });
  }

  const hrv = day.hrv.value;
  if (hrv !== null) {
    const baseline = baselineAt(days, index, 'hrv');
    const status = rangeStatus(hrv, baseline);
    const pct = percentFromBaseline(hrv, baseline);
    const value = formatNumber(hrv, 0, language);
    if (baseline && status && pct !== null) {
      lines.push({
        id: 'hrv',
        text: t(`brief.hrv.${status}`, {
          value,
          pct: Math.abs(Math.round(pct)),
          low: formatNumber(baseline.low, 0, language),
          high: formatNumber(baseline.high, 0, language),
        }),
      });
    } else {
      lines.push({ id: 'hrv', text: t('brief.hrv.nobaseline', { value }) });
    }
  }

  const asleep = day.sleep.asleepS;
  if (asleep !== null) {
    const need = day.sleep.need.value;
    lines.push({
      id: 'sleep',
      text: need === null ? t('brief.sleepOnly', { asleep: formatDuration(t, asleep) }) : t('brief.sleep', { asleep: formatDuration(t, asleep), need: formatDuration(t, need) }),
    });
  }

  const debt = day.sleep.debt.value;
  if (debt !== null && debt >= 15 * 60) lines.push({ id: 'debt', text: t('brief.debt', { debt: formatDuration(t, debt) }) });

  const bedtime = tonightBedtime(days, index, wake);
  if (bedtime) lines.push({ id: 'bedtime', text: t('brief.bedtime', { bed: bedtime.bed, wake: bedtime.wake, need: bedtime.need }) });

  const countdown = eventLine(t, event);
  if (countdown !== null) lines.push({ id: 'event', text: countdown });

  return lines;
}

function feelingSentence(t: TFunction, feeling: FeelingFirst): string {
  const what = t(feeling.phraseKey);
  return feeling.daysAgo === 0 ? t('brief.sum.feelingToday', { what }) : t('brief.sum.feeling', { what, n: feeling.daysAgo, total: FEELING_FIRST_DAYS });
}

function feelingReason(t: TFunction, language: Language, feeling: FeelingFirst): string {
  const what = t(feeling.phraseKey);
  return feeling.daysAgo === 0
    ? t('brief.plan.feelingReasonToday', { what, total: FEELING_FIRST_DAYS })
    : t('brief.plan.feelingReason', { what, date: formatLongDay(feeling.day, language), n: feeling.daysAgo, total: FEELING_FIRST_DAYS });
}

/** The morning brief in whole sentences, so a preview never stops inside a number. */
export function briefSummary(
  t: TFunction,
  language: Language,
  days: readonly DayRecord[],
  index: number,
  logs: FeelingLogs,
  targetsHidden = false,
  hidden: readonly StealthMetric[] = [],
  wake: number | null = null,
): string[] {
  const day = days[index];
  if (!day) return [];
  const sentences: string[] = [];
  const band = readinessBand(visibleReadiness(day).value);
  const nightsLeft = readinessNightsLeft(days, index);
  const feeling = feelingFirst(logs, day.day);
  if (feeling !== null) sentences.push(feelingSentence(t, feeling));
  else if (hidden.includes('readiness')) sentences.push(t('brief.readinessStealth'));
  else if (band !== null) sentences.push(t(`brief.sum.${band}`));
  else if (nightsLeft !== null) sentences.push(nightsLeft === 1 ? t('brief.readinessHiddenOne') : t('brief.readinessHidden', { count: nightsLeft }));
  const asleep = day.sleep.asleepS;
  const need = day.sleep.need.value;
  if (asleep !== null) sentences.push(need === null ? t('brief.sleepOnly', { asleep: formatDuration(t, asleep) }) : t('brief.sum.sleep', { asleep: formatHm(asleep), need: formatHm(need) }));
  const aim = targetsHidden ? null : aimAt(days, index, logs);
  const bed = tonightBedtime(days, index, wake)?.bed ?? null;
  const low = aim === null ? null : formatLoad(aim.low, language);
  const high = aim === null ? null : formatLoad(aim.high, language);
  if (low !== null && high !== null && bed !== null) sentences.push(t('brief.sum.aimBed', { low, high, bed }));
  else if (low !== null && high !== null) sentences.push(t('brief.sum.aim', { low, high }));
  else if (bed !== null) sentences.push(t('brief.sum.bed', { bed }));
  return sentences;
}

export type PlanTone = 'info' | 'purple' | 'warning' | 'positive' | 'neutral';

export interface PlanItem {
  id: string;
  title: string;
  reason: string;
  /** Null opens the sheet that explains an easy day. */
  href: Href | null;
  pill: { label: string; tone: PlanTone } | null;
}

export const BEHAVIOUR_MIN_DROP_PCT = 3;

export interface BehaviourLink {
  questionId: string;
  labelKey: TranslationKey;
  deltaPct: number;
  nWith: number;
  nWithout: number;
}

export const HABIT_RECENT_DAYS = 2;

export function loggedRecently(journal: Record<string, Record<string, JournalAnswer>>, questionId: string, today: string): boolean {
  for (let back = 0; back < HABIT_RECENT_DAYS; back++) {
    const answer = journal[addDays(today, -back)]?.[questionId];
    if (answer === true || (typeof answer === 'number' && answer > 0)) return true;
  }
  return false;
}

export function worstBehaviour(
  days: readonly DayRecord[],
  journal: Record<string, Record<string, JournalAnswer>>,
  selected: readonly string[] | null,
  today: string,
): BehaviourLink | null {
  let worst: BehaviourLink | null = null;
  for (const question of activeQuestions(selected)) {
    if (!isWatchedHabit(question.id) || !loggedRecently(journal, question.id, today)) continue;
    const result = compareBehaviour(days, journal, question.id, 'readiness');
    if (!result.enough || result.deltaPct === null || result.deltaPct > -BEHAVIOUR_MIN_DROP_PCT) continue;
    if (worst === null || result.deltaPct < worst.deltaPct) {
      worst = { questionId: question.id, labelKey: question.labelKey, deltaPct: result.deltaPct, nWith: result.nWith, nWithout: result.nWithout };
    }
  }
  return worst;
}

function readinessTitle(t: TFunction, band: 'high' | 'medium' | 'low' | null): string {
  if (band === 'high') return t('brief.plan.high');
  if (band === 'low') return t('brief.plan.low');
  if (band === 'medium') return t('brief.plan.medium');
  return t('brief.plan.calibrating');
}

export function morningPlan(
  t: TFunction,
  language: Language,
  days: readonly DayRecord[],
  index: number,
  logs: FeelingLogs,
  selectedQuestions: readonly string[] | null,
  targetsHidden = false,
  event: EventStatus = { kind: 'none' },
  hidden: readonly StealthMetric[] = [],
  wake: number | null = null,
): PlanItem[] {
  const day = days[index];
  if (!day) return [];
  const lines = briefLines(t, language, days, index, event, hidden, wake);
  const readinessHidden = hidden.includes('readiness');
  const text = (id: string): string | null => lines.find((line) => line.id === id)?.text ?? null;
  const items: PlanItem[] = [];

  const readinessText = text('readiness');
  const hrvText = text('hrv');
  const feeling = feelingFirst(logs, day.day);
  if (readinessText !== null || hrvText !== null || feeling !== null) {
    const readiness = visibleReadiness(day).value;
    const band = readinessText !== null && readiness !== null ? readinessBand(readiness) : null;
    const target = targetsHidden ? null : aimAt(days, index, logs);
    const feelingText = feeling === null ? null : feelingReason(t, language, feeling);
    items.push({
      id: feeling !== null ? 'feeling' : readinessText !== null ? 'readiness' : 'hrv',
      title: feeling !== null ? t('brief.plan.feeling') : readinessHidden ? t('brief.plan.hidden') : readinessText !== null ? readinessTitle(t, band) : t('brief.plan.hrv'),
      reason: [feelingText, readinessText, hrvText].filter((part): part is string => part !== null).join(' '),
      href:
        feeling !== null
          ? null
          : readinessText !== null
            ? { pathname: '/training', params: { day: day.day, range: 'day' } }
            : { pathname: '/health/vital/[vital]', params: { vital: 'hrv', day: day.day } },
      pill: target === null ? null : { label: t('brief.pill.load', { low: formatLoad(target.low, language), high: formatLoad(target.high, language) }), tone: 'info' },
    });
  }

  const sleepText = text('sleep');
  if (sleepText !== null) {
    const debt = day.sleep.debt.value;
    const owing = debt !== null && debt >= 15 * 60;
    items.push({
      id: 'sleep',
      title: owing ? t('brief.plan.debt') : t('brief.plan.sleep'),
      reason: [sleepText, text('debt')].filter((part): part is string => part !== null).join(' '),
      href: { pathname: '/sleep', params: { day: day.day, range: 'day' } },
      pill:
        owing && debt !== null
          ? { label: t('brief.pill.debt', { debt: formatHm(debt) }), tone: 'warning' }
          : day.sleep.asleepS === null
            ? null
            : { label: t('brief.pill.asleep', { asleep: formatHm(day.sleep.asleepS) }), tone: 'purple' },
    });
  }

  const bedtime = tonightBedtime(days, index, wake);
  const bedtimeText = text('bedtime');
  if (bedtime !== null && bedtimeText !== null) {
    items.push({
      id: 'bedtime',
      title: t('brief.plan.bed', { bed: bedtime.bed }),
      reason: bedtimeText,
      href: '/sleep/tonight',
      pill: { label: t('brief.pill.bedtime', { bed: bedtime.bed }), tone: 'purple' },
    });
  }

  const habit = worstBehaviour(days.slice(0, index + 1), logs.journal, selectedQuestions, day.day);
  if (habit !== null) {
    const pct = formatNumber(Math.abs(habit.deltaPct), 0, language);
    items.push({
      id: 'habit',
      title: t('brief.plan.habit'),
      reason: t('brief.plan.habitReason', { question: t(habit.labelKey), pct, nWith: habit.nWith, nWithout: habit.nWithout }),
      href: { pathname: '/journal', params: { tab: 'impacts' } },
      pill: { label: t('brief.pill.habit', { pct }), tone: 'warning' },
    });
  }

  const countdown = text('event');
  const first = items[0];
  if (countdown !== null && first !== undefined) items[0] = { ...first, reason: `${first.reason} ${countdown}` };
  return items;
}

export function morningQuestion(t: TFunction, days: readonly DayRecord[], index: number, hidden: readonly StealthMetric[] = []): string {
  const day = days[index];
  if (!day) return t('brief.ask.today');
  const hrv = day.hrv.value;
  if (hrv !== null && rangeStatus(hrv, baselineAt(days, index, 'hrv')) === 'below') return t('brief.ask.hrvLow');
  const readiness = hidden.includes('readiness') ? null : visibleReadiness(day).value;
  if (readiness !== null && readinessBand(readiness) === 'low') return t('brief.ask.readinessLow');
  return t('brief.ask.today');
}
