import type { DayRecord } from '@openhoop/core';
import type { Href } from 'expo-router';

import { countKey, type TranslationKey } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { formatDuration, formatNumber, formatSigned } from '@/lib/format';
import { toDisplayLoad } from '@/lib/loadDisplay';
import { temperatureIn, temperatureUnit } from '@/lib/units';
import { METRIC_SPECS, vitalRoute, type MetricSlug } from '@/ui/daily/metrics';

import { formatLongDay } from './dailyDerived';
import type { Baseline } from './derived';
import { journalRows } from './eveningReview';
import type { JournalQuestion } from './journalQuestions';
import { STAND_OUT_KEYS, STAND_OUT_SPAN, judgeFor, type NotCompared, type StandOutDay, type StandOutItem, type StandOutKey, type StandOutState, type StandOutValue } from './standOut';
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

/** Where things sit on a bar from 0 to 1 that has the usual in its middle. */
export interface StandOutTrack {
  usualFrom: number;
  usualTo: number;
  dot: number;
  /** The usual nights or days it was compared with. */
  earlier: readonly number[];
}

/** One compared value, whether it stood out or was like the wearer's own days. */
export interface StandOutRowView {
  key: StandOutKey;
  name: string;
  value: string;
  standsOut: boolean;
  direction: StandOutItem['direction'] | null;
  /** How far from the average of the usual, signed with its unit; for a value that stood out. */
  delta: string | null;
  /** The value and the usual range in words; for a value that stood out. */
  detail: string | null;
  /** How many usual nights or days it passed; for a value that stood out. */
  rank: string | null;
  track: StandOutTrack | null;
  label: string;
  href: Href;
}

export interface StandOutNotComparedView {
  key: StandOutKey;
  name: string;
  reason: string;
}

export interface StandOutWaitingView {
  title: string;
  body: string;
  values: readonly { key: StandOutKey; name: string; soFar: string | null }[];
}

export interface StandOutLoggedView {
  id: string;
  name: string;
  value: string | null;
}

export interface StandOutHistoryView {
  day: string;
  label: string;
  /** Which values and which way, for example "HRV lower, resting heart rate higher". */
  summary: string;
  /** The same values without their directions, for a short row. */
  names: string;
}

export interface StandOutNoteView {
  title: string;
  sub: string;
  href: Href;
}

/** `headline` is the one answer; `body` explains it and is null when the findings themselves are the answer. */
export interface StandOutView {
  kind: StandOutState['kind'];
  headline: string;
  /** Which values went which way and how many others were like the wearer's own days; null when nothing was compared. */
  sub: string | null;
  body: string | null;
  findings: readonly StandOutFindingView[];
  /** How many stood out beyond the ones listed; null when all are. */
  more: string | null;
  /** The night is over, but only just; null otherwise. */
  caution: string | null;
  rows: readonly StandOutRowView[];
  legend: { bar: string; dots: string };
  waiting: StandOutWaitingView | null;
  comparedNames: readonly string[];
  notCompared: readonly StandOutNotComparedView[];
  logged: readonly StandOutLoggedView[];
  note: StandOutNoteView | null;
  history: readonly StandOutHistoryView[];
  /** For example "26 of your last 30 days had nothing that stood out"; null with fewer than two judged days. */
  quiet: string | null;
  decided: readonly string[];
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
type Span = 'night' | 'day';

const SENTENCE: Readonly<Record<'night' | 'day' | 'asleep' | 'steps', Readonly<Record<Direction, TranslationKey>>>> = {
  night: { above: 'standOut.night.above', below: 'standOut.night.below' },
  day: { above: 'standOut.day.above', below: 'standOut.day.below' },
  asleep: { above: 'standOut.asleep.above', below: 'standOut.asleep.below' },
  steps: { above: 'standOut.steps.above', below: 'standOut.steps.below' },
};

const RANK: Readonly<Record<Span, Readonly<Record<Direction, { all: TranslationKey; some: TranslationKey }>>>> = {
  night: {
    above: { all: 'standOut.rank.night.aboveAll', some: 'standOut.rank.night.above' },
    below: { all: 'standOut.rank.night.belowAll', some: 'standOut.rank.night.below' },
  },
  day: {
    above: { all: 'standOut.rank.day.aboveAll', some: 'standOut.rank.day.above' },
    below: { all: 'standOut.rank.day.belowAll', some: 'standOut.rank.day.below' },
  },
};

/** The usual (one spread either side) takes the middle quarter of the bar. */
const TRACK_SPREADS = 4;
const TRACK_EDGE = 0.03;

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
  signed: (shown: number) => string;
}

function unitNumber({ language }: StandOutText, decimals: number, unit: string, scale: (value: number) => number = (v) => v): Shown {
  const space = unit === '%' || unit === '' ? '' : ' ';
  const bare = (shown: number): string => formatNumber(shown, decimals, language);
  return {
    round: (value) => Number(scale(value).toFixed(decimals)),
    bare,
    text: (shown) => `${bare(shown)}${space}${unit}`,
    signed: (shown) => `${formatSigned(shown, decimals, language)}${space}${unit}`,
  };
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
      const signed = (seconds: number): string => `${seconds < 0 ? '−' : '+'}${formatDuration(t, Math.abs(seconds))}`;
      return { round: (hours) => Math.round(hours * 60) * 60, bare: duration, text: duration, signed };
    }
  }
}

function distanceDetail(item: StandOutItem, text: StandOutText): string {
  const shown = shownOf(item.key, text);
  const value = shown.round(item.value);
  const low = shown.round(item.range.low);
  const high = shown.round(item.range.high);
  const gap = item.direction === 'above' ? value - high : low - value;
  const params = { value: shown.text(value), low: shown.bare(low), high: shown.text(high) };
  if (gap <= 0) return text.t('standOut.distance.inside', params);
  return text.t(item.direction === 'above' ? 'standOut.distance.above' : 'standOut.distance.below', { ...params, gap: shown.text(gap) });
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

/** A name inside a sentence: lower case, except for a short name in capitals such as HRV. */
function inSentence(name: string, first: boolean): string {
  if (first) return name.charAt(0).toUpperCase() + name.slice(1);
  return /^[A-Z0-9]{2,}\b/.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1);
}

function joined(names: readonly string[], t: TFunction, opening = true): string {
  const parts = names.map((name, i) => inSentence(name, opening && i === 0));
  if (parts.length <= 1) return parts[0] ?? '';
  return t('offNightCard.and', { first: parts.slice(0, -1).join(', '), last: parts[parts.length - 1] ?? '' });
}

function findingView(item: StandOutItem, day: string, text: StandOutText): StandOutFindingView {
  const { t } = text;
  return {
    key: item.key,
    name: nameOf(item.key, t),
    sentence: t(sentenceKey(item), { name: nameOf(item.key, t), beyond: item.beyond, of: item.of }),
    detail: distanceDetail(item, text),
    href: hrefOf(item.key, day),
  };
}

function place(value: number, range: Baseline): number {
  const spread = (range.high - range.low) / 2;
  const offset = spread > 0 ? (value - range.mean) / (2 * TRACK_SPREADS * spread) : Math.sign(value - range.mean) / 2;
  return Math.min(1 - TRACK_EDGE, Math.max(TRACK_EDGE, 0.5 + offset));
}

function trackOf({ value, range, earlier }: StandOutValue): StandOutTrack | null {
  if (range === null) return null;
  const half = 1 / (2 * TRACK_SPREADS);
  return { usualFrom: 0.5 - half, usualTo: 0.5 + half, dot: place(value, range), earlier: earlier.map((v) => place(v, range)) };
}

function rowView(value: StandOutValue, item: StandOutItem | undefined, day: string, text: StandOutText): StandOutRowView {
  const { t } = text;
  const shown = shownOf(value.key, text);
  const name = nameOf(value.key, t);
  const valueText = shown.text(shown.round(value.value));
  const base = { key: value.key, name, value: valueText, track: trackOf(value), href: hrefOf(value.key, day) };
  if (item === undefined) {
    return { ...base, standsOut: false, direction: null, delta: null, detail: null, rank: null, label: t('standOut.row.like', { name, value: valueText }) };
  }
  const span: Span = STAND_OUT_SPAN[item.key];
  const delta = shown.signed(shown.round(item.value) - shown.round(item.range.mean));
  const detail = t(span === 'night' ? 'standOut.row.night' : 'standOut.row.day', { value: valueText, low: shown.bare(shown.round(item.range.low)), high: shown.bare(shown.round(item.range.high)) });
  const keys = RANK[span][item.direction];
  const rank = item.beyond === item.of ? t(keys.all) : t(keys.some, { beyond: item.beyond, of: item.of });
  return { ...base, standsOut: true, direction: item.direction, delta, detail, rank, label: `${name} ${delta}. ${detail} ${rank}` };
}

function notComparedText({ key, reason, missing }: NotCompared, t: TFunction): string {
  if (reason === 'history') return t(countKey(missing, 'standOut.needsOne', 'standOut.needs'), { count: missing });
  if (reason === 'notOver') return t(key === 'steps' || key === 'load' ? 'standOut.notCompared.dayNotOver' : 'standOut.notCompared.nightNotOver');
  return t(`standOut.notCompared.${reason}`);
}

function waitingOf(notCompared: readonly NotCompared[], text: StandOutText): StandOutWaitingView | null {
  const { t } = text;
  const open = notCompared.filter((n) => n.reason === 'notOver' && STAND_OUT_SPAN[n.key] === 'day');
  if (open.length === 0) return null;
  return {
    title: t('standOut.waiting.title'),
    body: t('standOut.waiting.body'),
    values: open.map(({ key, soFar }) => {
      const shown = shownOf(key, text);
      return { key, name: nameOf(key, t), soFar: soFar === null ? null : t('standOut.waiting.soFar', { value: shown.text(shown.round(soFar)) }) };
    }),
  };
}

const NO_VALUES_BODY = {
  none: 'standOut.noValues.none',
  clock: 'standOut.noValues.clock',
  running: 'standOut.noValues.running',
  gap: 'standOut.noValues.gap',
} as const satisfies Record<string, TranslationKey>;

export function standOutHeadline(state: StandOutState, t: TFunction): string {
  if (state.kind === 'no-values') return t('standOut.noValues');
  if (state.kind === 'needs-history') return t(countKey(state.missing, 'standOut.needsOne', 'standOut.needs'), { count: state.missing });
  if (state.total === 0) return t('standOut.nothing');
  return t(countKey(state.total, 'standOut.countOne', 'standOut.count'), { count: state.total });
}

function inKeyOrder<T extends { key: StandOutKey }>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => STAND_OUT_KEYS.indexOf(a.key) - STAND_OUT_KEYS.indexOf(b.key));
}

function directionSentence(names: readonly string[], direction: Direction, t: TFunction): string {
  const one = names.length === 1;
  const key: TranslationKey = direction === 'above' ? (one ? 'standOut.sub.higherOne' : 'standOut.sub.higher') : one ? 'standOut.sub.lowerOne' : 'standOut.sub.lower';
  return t(key, { names: joined(names, t) });
}

function subOf(state: StandOutState, t: TFunction): string | null {
  if (state.kind !== 'compared') return null;
  const compared = state.compared.length;
  if (state.total === 0) return compared === 1 ? t('standOut.sub.allOne') : t('standOut.sub.all', { count: compared });
  const parts: string[] = [];
  for (const direction of ['above', 'below'] as const) {
    const names = inKeyOrder(state.items.filter((item) => item.direction === direction)).map((item) => nameOf(item.key, t));
    if (names.length > 0) parts.push(directionSentence(names, direction, t));
  }
  const others = compared - state.total;
  if (others > 0) parts.push(others === 1 ? t('standOut.sub.othersOne') : t('standOut.sub.others', { count: others }));
  return parts.join(' ');
}

function bodyOf(state: StandOutState, t: TFunction): string | null {
  if (state.kind === 'no-values') return t(NO_VALUES_BODY[state.reason]);
  if (state.kind === 'needs-history') return t('standOut.needsBody');
  return state.total === 0 ? t('standOut.nothingBody') : null;
}

function moreOf(state: StandOutState, t: TFunction): string | null {
  const more = state.kind === 'compared' ? state.total - state.items.length : 0;
  return more > 0 ? t(countKey(more, 'standOut.moreOne', 'standOut.more'), { count: more }) : null;
}

interface AmountKeys {
  one: TranslationKey;
  other: TranslationKey;
}

const AMOUNT: Readonly<Partial<Record<TranslationKey, AmountKeys>>> = {
  'journal.unit.drinks': { one: 'standOut.amount.drinksOne', other: 'standOut.amount.drinks' },
  'journal.unit.glasses': { one: 'standOut.amount.glassesOne', other: 'standOut.amount.glasses' },
  'journal.unit.cups': { one: 'standOut.amount.cupsOne', other: 'standOut.amount.cups' },
};

function answerText(question: JournalQuestion, answer: JournalAnswer, { t, language }: StandOutText): string | null {
  if (typeof answer !== 'number') return null;
  const amount = question.unitKey === undefined ? undefined : AMOUNT[question.unitKey];
  const count = formatNumber(answer, 0, language);
  return amount === undefined ? count : t(countKey(answer, amount.one, amount.other), { count });
}

function historyView({ day, found, total }: StandOutDay, { t, language }: StandOutText): StandOutHistoryView {
  const groups = (['above', 'below'] as const).flatMap((direction) => {
    const names = inKeyOrder(found.filter((f) => f.direction === direction)).map((f) => nameOf(f.key, t));
    return names.length === 0 ? [] : [{ direction, names }];
  });
  const parts = groups.map(({ direction, names }, i) =>
    t(direction === 'above' ? 'standOut.history.higher' : 'standOut.history.lower', { names: joined(names, t, i === 0) }),
  );
  const more = total - found.length;
  const summary = parts.join(', ');
  const names = found.map((f) => nameOf(f.key, t)).join(', ');
  return {
    day,
    label: formatLongDay(day, language),
    summary: more > 0 ? t('standOut.historyMore', { names: summary, count: more }) : summary,
    names: more > 0 ? t('standOut.historyMore', { names, count: more }) : names,
  };
}

export interface StandOutSource {
  days: readonly DayRecord[];
  index: number;
  journal: Record<string, Record<string, JournalAnswer>>;
  questions: readonly string[] | null;
}

/** `history: false` leaves out the other days and the quiet count, which only the page shows. */
export function standOutView({ days, index, journal, questions }: StandOutSource, text: StandOutText, { history = true }: { history?: boolean } = {}): StandOutView {
  const { t } = text;
  const judge = judgeFor(days);
  const state = judge.at(index);
  const day = days[index]?.day ?? null;
  const items = state.kind === 'compared' ? state.items : [];
  const quiet = day === null || !history ? { quiet: 0, judged: 0 } : judge.quiet(index);
  return {
    kind: state.kind,
    headline: standOutHeadline(state, t),
    sub: subOf(state, t),
    body: bodyOf(state, t),
    findings: day === null ? [] : items.map((item) => findingView(item, day, text)),
    more: moreOf(state, t),
    caution: state.kind === 'compared' && state.mayStillRun ? t('standOut.mayStillRun') : null,
    rows: state.kind === 'compared' && day !== null ? state.values.map((value) => rowView(value, items.find((item) => item.key === value.key), day, text)) : [],
    legend: { bar: t('standOut.legend.bar'), dots: t('standOut.legend.dots') },
    waiting: waitingOf(state.notCompared, text),
    comparedNames: state.kind === 'compared' ? state.compared.map((key) => nameOf(key, t)) : [],
    notCompared: state.notCompared.filter((n) => !(n.reason === 'notOver' && STAND_OUT_SPAN[n.key] === 'day')).map((n) => ({ key: n.key, name: nameOf(n.key, t), reason: notComparedText(n, t) })),
    logged: day === null ? [] : journalRows(journal, day, questions).map(({ question, answer }) => ({ id: question.id, name: t(question.nameKey), value: answerText(question, answer, text) })),
    note: day === null ? null : { title: t('standOut.note.title'), sub: t('standOut.note.sub'), href: { pathname: '/journal/log', params: { day } } },
    history: day === null || !history ? [] : judge.history(day).map((entry) => historyView(entry, text)),
    quiet: quiet.judged < 2 ? null : t('standOut.quietDays', { quiet: quiet.quiet, judged: quiet.judged }),
    decided: [t('standOut.decided'), t('standOut.decidedLimits')],
  };
}

/** Names joined into a phrase that opens a sentence, for example "Steps and Load". */
export function joinedNames(names: readonly string[], t: TFunction): string {
  return joined(names, t);
}

/** The two paragraphs behind "How it is made". */
export function standOutMethod(t: TFunction): readonly string[] {
  return [t('standOut.how'), t('standOut.howLimits')];
}
