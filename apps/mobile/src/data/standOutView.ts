import type { DayRecord } from '@openhoop/core';
import type { Href } from 'expo-router';

import { countKey, type TranslationKey } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { formatDuration, formatNumber } from '@/lib/format';
import { toDisplayLoad } from '@/lib/loadDisplay';
import { temperatureIn, temperatureUnit } from '@/lib/units';
import { METRIC_SPECS, vitalRoute, type MetricSlug } from '@/ui/daily/metrics';

import { formatLongDay } from './dailyDerived';
import { journalRows } from './eveningReview';
import type { JournalQuestion } from './journalQuestions';
import { standOutAt, standOutHistory, type StandOutItem, type StandOutKey, type StandOutState } from './standOut';
import { termName, type TermId } from './terms';
import type { Language, Units } from './types';
import type { JournalAnswer } from './userData';

export interface StandOutText {
  t: TFunction;
  language: Language;
  units: Units;
}

export interface StandOutFindingView {
  key: StandOutKey;
  name: string;
  sentence: string;
  detail: string;
  href: Href;
}

export interface StandOutLoggedView {
  id: string;
  name: string;
  value: string | null;
}

export interface StandOutHistoryView {
  day: string;
  label: string;
  names: string;
}

/** `headline` is the one answer; `body` explains it and is null when the findings themselves are the answer. */
export interface StandOutView {
  kind: StandOutState['kind'];
  headline: string;
  body: string | null;
  findings: readonly StandOutFindingView[];
  comparedNames: readonly string[];
  logged: readonly StandOutLoggedView[];
  history: readonly StandOutHistoryView[];
}

const TERM: Readonly<Record<StandOutKey, TermId>> = {
  restingHr: 'restingHr',
  hrv: 'hrv',
  respiratoryRate: 'respiratoryRate',
  skinTemp: 'skinTemp',
  spo2: 'spo2',
  asleepH: 'asleep',
  steps: 'steps',
  load: 'load',
};

type Direction = StandOutItem['direction'];

const SENTENCE: Readonly<Record<'night' | 'day' | 'asleep' | 'steps', Readonly<Record<Direction, TranslationKey>>>> = {
  night: { above: 'standOut.night.above', below: 'standOut.night.below' },
  day: { above: 'standOut.day.above', below: 'standOut.day.below' },
  asleep: { above: 'standOut.asleep.above', below: 'standOut.asleep.below' },
  steps: { above: 'standOut.steps.above', below: 'standOut.steps.below' },
};

function sentenceKey({ key, span, direction }: StandOutItem): TranslationKey {
  if (key === 'asleepH') return SENTENCE.asleep[direction];
  if (key === 'steps') return SENTENCE.steps[direction];
  return SENTENCE[span][direction];
}

const VITAL_SLUG: Readonly<Partial<Record<StandOutKey, MetricSlug>>> = { restingHr: 'rhr', hrv: 'hrv', respiratoryRate: 'resp', skinTemp: 'temp', spo2: 'spo2' };

interface Shown {
  /** The value in the unit and at the rounding the rest of the app shows. */
  round: (value: number) => number;
  bare: (shown: number) => string;
  text: (shown: number) => string;
}

function unitNumber({ language }: StandOutText, decimals: number, unit: string, scale: (value: number) => number = (v) => v): Shown {
  const space = unit === '%' || unit === '' ? '' : ' ';
  const bare = (shown: number): string => formatNumber(shown, decimals, language);
  return { round: (value) => Number(scale(value).toFixed(decimals)), bare, text: (shown) => `${bare(shown)}${space}${unit}` };
}

function shownOf(key: StandOutKey, text: StandOutText): Shown {
  const { t, units } = text;
  switch (key) {
    case 'restingHr':
      return unitNumber(text, METRIC_SPECS.rhr.decimals, t('unit.bpm'));
    case 'hrv':
      return unitNumber(text, METRIC_SPECS.hrv.decimals, t('unit.ms'));
    case 'respiratoryRate':
      return unitNumber(text, METRIC_SPECS.resp.decimals, t('unit.perMin'));
    case 'spo2':
      return unitNumber(text, METRIC_SPECS.spo2.decimals, t('unit.percent'));
    case 'skinTemp':
      return unitNumber(text, METRIC_SPECS.temp.decimals, temperatureUnit(units), (celsius) => temperatureIn(celsius, units));
    case 'steps':
      return unitNumber(text, 0, '');
    case 'load':
      return unitNumber(text, 0, '', toDisplayLoad);
    case 'asleepH': {
      const duration = (seconds: number): string => formatDuration(t, seconds);
      return { round: (hours) => Math.round(hours * 60) * 60, bare: duration, text: duration };
    }
  }
}

function detailOf(item: StandOutItem, text: StandOutText): string {
  const shown = shownOf(item.key, text);
  const value = shown.round(item.value);
  const low = shown.round(item.usual.low);
  const high = shown.round(item.usual.high);
  const gap = item.direction === 'above' ? value - high : low - value;
  return text.t(item.direction === 'above' ? 'standOut.distance.above' : 'standOut.distance.below', {
    value: shown.text(value),
    gap: shown.text(Math.max(0, gap)),
    low: shown.bare(low),
    high: shown.text(high),
  });
}

function hrefOf(key: StandOutKey, day: string): Href {
  const slug = VITAL_SLUG[key];
  if (slug !== undefined) return `${vitalRoute(slug)}?day=${encodeURIComponent(day)}`;
  if (key === 'steps') return { pathname: '/training/steps', params: { day } };
  return { pathname: key === 'load' ? '/training' : '/sleep', params: { day, range: 'day' } };
}

function nameOf(key: StandOutKey, t: TFunction): string {
  return termName(TERM[key], t);
}

function findingView(item: StandOutItem, day: string, text: StandOutText): StandOutFindingView {
  const { t } = text;
  return {
    key: item.key,
    name: nameOf(item.key, t),
    sentence: t(sentenceKey(item), { name: nameOf(item.key, t), beyond: item.beyond, of: item.of }),
    detail: detailOf(item, text),
    href: hrefOf(item.key, day),
  };
}

const NO_VALUES_BODY = { none: 'standOut.noValues.none', clock: 'standOut.noValues.clock', running: 'standOut.noValues.running' } as const satisfies Record<string, TranslationKey>;

export function standOutHeadline(state: StandOutState, t: TFunction): string {
  if (state.kind === 'no-values') return t('standOut.noValues');
  if (state.kind === 'needs-history') return t(countKey(state.missing, 'standOut.needsOne', 'standOut.needs'), { count: state.missing });
  if (state.items.length === 0) return t('standOut.nothing');
  return t(countKey(state.items.length, 'standOut.countOne', 'standOut.count'), { count: state.items.length });
}

function bodyOf(state: StandOutState, t: TFunction): string | null {
  if (state.kind === 'no-values') return t(NO_VALUES_BODY[state.reason]);
  if (state.kind === 'needs-history') return t('standOut.needsBody');
  return state.items.length === 0 ? t('standOut.nothingBody') : null;
}

function answerText(question: JournalQuestion, answer: JournalAnswer, text: StandOutText): string | null {
  if (typeof answer !== 'number') return null;
  const count = formatNumber(answer, 0, text.language);
  return question.unitKey === undefined ? count : `${count} ${text.t(question.unitKey)}`;
}

export interface StandOutSource {
  days: readonly DayRecord[];
  index: number;
  journal: Record<string, Record<string, JournalAnswer>>;
  questions: readonly string[] | null;
}

export function standOutView({ days, index, journal, questions }: StandOutSource, text: StandOutText): StandOutView {
  const { t, language } = text;
  const state = standOutAt(days, index);
  const day = days[index]?.day ?? null;
  const items = state.kind === 'compared' ? state.items : [];
  return {
    kind: state.kind,
    headline: standOutHeadline(state, t),
    body: bodyOf(state, t),
    findings: day === null ? [] : items.map((item) => findingView(item, day, text)),
    comparedNames: state.kind === 'compared' ? state.compared.map((key) => nameOf(key, t)) : [],
    logged: day === null ? [] : journalRows(journal, day, questions).map(({ question, answer }) => ({ id: question.id, name: t(question.nameKey), value: answerText(question, answer, text) })),
    history: day === null ? [] : standOutHistory(days, day).map((entry) => ({ day: entry.day, label: formatLongDay(entry.day, language), names: entry.keys.map((key) => nameOf(key, t)).join(', ') })),
  };
}

/** The two paragraphs behind "How this is worked out". */
export function standOutMethod(t: TFunction): readonly string[] {
  return [t('standOut.how'), t('standOut.howLimits')];
}
