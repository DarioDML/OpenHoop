import { formatHm, formatMinutes } from '@/data/dailyDerived';
import { addDays } from '@/data/derived';
import { dayCount } from '@/data/lookBack/periods';
import { LOOK_BACK, type OtherWayValue, type Slide, type StoryRecord, type Story, type KindTime } from '@/data/lookBack/types';
import type { ActivityType } from '@/data/activityDerived';
import type { Language, Units } from '@/data/types';
import type { TFunction } from '@/i18n/useT';
import { formatNumber, formatSigned } from '@/lib/format';
import { toDisplayLoad } from '@/lib/loadDisplay';
import { distanceIn, distanceUnit, weightIn, weightUnit } from '@/lib/units';
import { monthName } from '@/ui/load/trendText';
import { monthShort } from '@/ui/readiness/format';

export interface SlideText {
  kicker: string;
  number: string;
  unit: string | null;
  sub: string;
  headline: string;
  body: string;
  footnote: string | null;
}

export interface StoryTextContext {
  t: TFunction;
  language: Language;
  units: Units;
  today: string;
}

export interface RecordRow {
  label: string;
  detail: string;
  value: string;
  day: string;
}

export interface CompareRow {
  label: string;
  earlier: string;
  current: string;
}

export interface WeekRow {
  label: string;
  first: string;
  latest: string;
}

export interface KindRow {
  kind: ActivityType;
  label: string;
  hours: string;
}

type Slides<K extends Slide['kind']> = Extract<Slide, { kind: K }>;
type Direction = 'more' | 'less' | 'same';
type Phase = 'early' | 'mid' | 'late';

const WORDS: Readonly<Record<Language, readonly string[]>> = {
  en: ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'],
  nl: ['één', 'twee', 'drie', 'vier', 'vijf', 'zes', 'zeven', 'acht', 'negen', 'tien', 'elf', 'twaalf'],
};

const QUARTER_MIN = 15;
export const STEADY_BEDTIME_MIN = 5;
const DAY_MIN = 1440;
const HALF_HOUR_S = 1800;
const SUBTLE_DAYS = 2;
const STEP_ROUND = 100;
const STEP_CHANGE_ROUND = 10;
const NAMED_RECORDS = ['cycling', 'running', 'walking', 'swimming', 'hiking'] as const;

export function numberWord(n: number, language: Language): string {
  return n >= 1 && n <= WORDS[language].length ? (WORDS[language][n - 1] ?? String(n)) : String(n);
}

export function clockWords(minutes: number, language: Language): string {
  const rounded = Math.ceil(minutes / QUARTER_MIN) * QUARTER_MIN;
  const wrapped = ((rounded % DAY_MIN) + DAY_MIN) % DAY_MIN;
  const hour = Math.floor(wrapped / 60) % 12 || 12;
  const next = (hour % 12) + 1;
  const quarter = wrapped % 60;
  const at = numberWord(hour, language);
  const after = numberWord(next, language);
  if (language === 'en') {
    if (quarter === 0) return at;
    if (quarter === 15) return `quarter past ${at}`;
    return quarter === 30 ? `half past ${at}` : `quarter to ${after}`;
  }
  if (quarter === 0) return `${at} uur`;
  if (quarter === 15) return `kwart over ${at}`;
  return quarter === 30 ? `half ${after}` : `kwart voor ${after}`;
}

export function weekPhase(weekStart: string): Phase {
  const date = Number(addDays(weekStart, 3).slice(8, 10));
  if (date <= 10) return 'early';
  return date <= 20 ? 'mid' : 'late';
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function locale(language: Language): string {
  return language === 'nl' ? 'nl-NL' : 'en-GB';
}

function utcDate(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
}

export function longDate(day: string, language: Language): string {
  return utcDate(day).toLocaleDateString(locale(language), { day: 'numeric', month: 'long', timeZone: 'UTC' });
}

function weekdayDate(day: string, language: Language): string {
  return utcDate(day).toLocaleDateString(locale(language), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}

export function monthOf(month: number, year: number, language: Language): string {
  return monthName(`${year}-${month.toString().padStart(2, '0')}-01`, language);
}

export function grouped(value: number, language: Language): string {
  const digits = Math.round(Math.abs(value)).toString();
  const text = digits.replace(/\B(?=(\d{3})+(?!\d))/g, language === 'nl' ? '.' : ',');
  return value < 0 ? `−${text}` : text;
}

function signedGrouped(value: number, language: Language): string {
  const text = grouped(value, language);
  return value > 0 ? `+${text}` : text;
}

function trimmed(value: number, language: Language): string {
  const rounded = Math.round(value * 10) / 10;
  return formatNumber(rounded, Number.isInteger(rounded) ? 0 : 1, language);
}

export function hoursMinutes(t: TFunction, seconds: number): string {
  const total = Math.round(seconds / 60);
  return t('lookBack.hm', { h: Math.floor(total / 60), m: (total % 60).toString().padStart(2, '0') });
}

export function shortDuration(t: TFunction, seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? t('format.min', { m: minutes }) : hoursMinutes(t, seconds);
}

function flooredHours(t: TFunction, seconds: number): string {
  const h = Math.floor(seconds / 3_600);
  return h > 0 ? t('format.h', { h }) : t('format.min', { m: Math.floor(seconds / 60) });
}

function direction(change: number): Direction {
  if (change > 0) return 'more';
  return change < 0 ? 'less' : 'same';
}

function roundSteps(value: number): number {
  return Math.round(value / STEP_ROUND) * STEP_ROUND;
}

function isRunning(story: Story, today: string): boolean {
  if (story.lastDay !== today) return false;
  const opening = story.slides.find((slide): slide is Slides<'shortOpening'> => slide.kind === 'shortOpening');
  return dayCount(opening?.until ?? story.lastDay, story.lastDay) - 1 <= SUBTLE_DAYS;
}

function sourceKey(source: 'band' | 'imported' | 'both'): 'band' | 'mixed' | 'imported' {
  if (source === 'both') return 'mixed';
  return source;
}

function weightText(kg: number, units: Units, language: Language): string {
  return `${trimmed(weightIn(kg, units), language)} ${weightUnit(units)}`;
}

function distanceText(meters: number, units: Units, language: Language): string {
  return `${trimmed(distanceIn(meters, units), language)} ${distanceUnit(units)}`;
}

interface Change {
  number: string;
  unit: string | null;
  direction: Direction;
}

function monthsOf(first: number, last: number, story: Story, ctx: StoryTextContext): { first: string; last: string } {
  return { first: monthOf(first, story.year, ctx.language), last: monthOf(last, story.year, ctx.language) };
}

function otherWayChange(item: Slides<'otherWay'>['items'][number], ctx: StoryTextContext): Change {
  const { language, t } = ctx;
  const delta = item.last.value - item.first.value;
  switch (item.value) {
    case 'restingHr': {
      const bpm = Math.round(item.last.value) - Math.round(item.first.value);
      return { number: formatSigned(bpm, 0, language), unit: t('unit.bpm'), direction: direction(bpm) };
    }
    case 'steps': {
      const steps = Math.round(delta / STEP_CHANGE_ROUND) * STEP_CHANGE_ROUND;
      return { number: signedGrouped(steps, language), unit: t('lookBack.unit.steps'), direction: direction(steps) };
    }
    default: {
      const minutes = Math.round(item.last.value / 60) - Math.round(item.first.value / 60);
      return { number: formatSigned(minutes, 0, language), unit: t('lookBack.unit.min'), direction: direction(minutes) };
    }
  }
}

function otherWayItem(item: Slides<'otherWay'>['items'][number], story: Story, ctx: StoryTextContext): string {
  const { language, t } = ctx;
  const months = monthsOf(item.first.month, item.last.month, story, ctx);
  const delta = Math.abs(item.last.value - item.first.value);
  switch (item.value) {
    case 'restingHr':
      return t('lookBack.otherWay.item.restingHr', { a: Math.round(item.first.value), b: Math.round(item.last.value), ...months });
    case 'steps':
      return t('lookBack.otherWay.item.steps', { value: grouped(Math.round(delta / STEP_CHANGE_ROUND) * STEP_CHANGE_ROUND, language) });
    case 'sleep':
      return t('lookBack.otherWay.item.sleep', { value: shortDuration(t, delta) });
    case 'training':
      return t('lookBack.otherWay.item.training', { value: shortDuration(t, delta) });
  }
}

type CompareRowData = Slides<'compare'>['rows'][number];

function compareChange(row: CompareRowData, ctx: StoryTextContext): Change {
  const { language, t } = ctx;
  if (row.value === 'trainingWeek') {
    const pct = row.earlier === 0 ? 0 : Math.round(((row.current - row.earlier) / row.earlier) * 100);
    return { number: formatSigned(pct, 0, language), unit: t('unit.percent'), direction: direction(pct) };
  }
  if (row.value === 'sleep') {
    const minutes = Math.round(row.current / 60) - Math.round(row.earlier / 60);
    return { number: formatSigned(minutes, 0, language), unit: t('lookBack.unit.min'), direction: direction(minutes) };
  }
  const bpm = Math.round(row.current) - Math.round(row.earlier);
  return { number: formatSigned(bpm, 0, language), unit: t('unit.bpm'), direction: direction(bpm) };
}

function leftList(left: Slides<'compare'>['left'], t: TFunction): string {
  const names = left.map((value) => t(`lookBack.compare.left.${value}`));
  const tail = names[names.length - 1] ?? '';
  const text = names.length < 2 ? tail : t('lookBack.listAnd', { head: names.slice(0, -1).join(', '), tail });
  return capitalise(text);
}

type WeekPick = 'sleep' | 'restingHr' | 'steps';

interface WeekPair {
  pick: WeekPick;
  first: number;
  latest: number;
}

function weekPairs(slide: Slides<'weeks'>): WeekPair[] {
  const pairs: WeekPair[] = [];
  const add = (pick: WeekPick, first: number | null, latest: number | null): void => {
    if (first !== null && latest !== null) pairs.push({ pick, first, latest });
  };
  add('sleep', slide.first.sleepS === null ? null : Math.round(slide.first.sleepS / 60), slide.latest.sleepS === null ? null : Math.round(slide.latest.sleepS / 60));
  add('restingHr', slide.first.restingHr === null ? null : Math.round(slide.first.restingHr), slide.latest.restingHr === null ? null : Math.round(slide.latest.restingHr));
  add('steps', slide.first.steps === null ? null : roundSteps(slide.first.steps), slide.latest.steps === null ? null : roundSteps(slide.latest.steps));
  return pairs;
}

function weekCell(pair: WeekPair, which: 'first' | 'latest', ctx: StoryTextContext): string {
  const value = pair[which];
  switch (pair.pick) {
    case 'sleep':
      return formatHm(value * 60);
    case 'restingHr':
      return String(value);
    case 'steps':
      return grouped(value, ctx.language);
  }
}

export function weekRows(slide: Slides<'weeks'>, ctx: StoryTextContext): WeekRow[] {
  return weekPairs(slide).map((pair) => ({ label: ctx.t(`lookBack.row.${pair.pick}`), first: weekCell(pair, 'first', ctx), latest: weekCell(pair, 'latest', ctx) }));
}

export function compareRows(slide: Slides<'compare'>, ctx: StoryTextContext): CompareRow[] {
  return slide.rows.map((row) => {
    const label = ctx.t(`lookBack.row.${row.value}`);
    if (row.value === 'restingHr') return { label, earlier: String(Math.round(row.earlier)), current: String(Math.round(row.current)) };
    return { label, earlier: formatHm(row.earlier), current: formatHm(row.current) };
  });
}

function recordLabel(record: StoryRecord, t: TFunction): string {
  switch (record.type) {
    case 'session': {
      const named = NAMED_RECORDS.find((kind) => kind === record.kind);
      return named === undefined ? t('lookBack.record.session', { type: t(`activity.type.${record.kind}`) }) : t(`lookBack.record.${named}`);
    }
    case 'steps':
      return t('lookBack.record.steps');
    case 'sleep':
      return t('lookBack.record.sleep');
    case 'set':
      return t('lookBack.record.set');
  }
}

function recordValue(record: StoryRecord, ctx: StoryTextContext): string {
  switch (record.type) {
    case 'session':
      return record.measure === 'distance' ? distanceText(record.value, ctx.units, ctx.language) : hoursMinutes(ctx.t, record.value);
    case 'steps':
      return grouped(record.value, ctx.language);
    case 'sleep':
      return hoursMinutes(ctx.t, record.value);
    case 'set':
      return `${weightText(record.weightKg, ctx.units, ctx.language)} × ${record.reps}`;
  }
}

export function recordRows(slide: Slides<'records'>, ctx: StoryTextContext): RecordRow[] {
  return slide.rows.map((record) => {
    const date = longDate(record.day, ctx.language);
    return {
      label: recordLabel(record, ctx.t),
      detail: record.type === 'set' ? `${record.exerciseName}, ${date}` : date,
      value: recordValue(record, ctx),
      day: record.day,
    };
  });
}

export function monthShortLabel(month: number, language: Language): string {
  const text = monthShort(`2000-${month.toString().padStart(2, '0')}-01`, language);
  return capitalise(text);
}

export function monthInitial(month: number, language: Language): string {
  return capitalise(utcDate(`2000-${month.toString().padStart(2, '0')}-01`).toLocaleDateString(locale(language), { month: 'narrow', timeZone: 'UTC' }));
}

export function pinValue(value: OtherWayValue, amount: number, language: Language): string {
  switch (value) {
    case 'restingHr':
      return String(Math.round(amount));
    case 'steps':
      return grouped(Math.round(amount / STEP_CHANGE_ROUND) * STEP_CHANGE_ROUND, language);
    case 'sleep':
      return formatHm(amount);
    case 'training':
      return String(Math.round(amount / 60));
  }
}

export function kindRows(kinds: readonly KindTime[], ctx: StoryTextContext): KindRow[] {
  return kinds.map((entry) => ({ kind: entry.kind, label: ctx.t(`activity.type.${entry.kind}`), hours: flooredHours(ctx.t, entry.seconds) }));
}

export function slideText(slide: Slide, story: Story, ctx: StoryTextContext): SlideText {
  const { t, language } = ctx;
  const year = story.year;
  const kicker = (key: 'sleep' | 'bedtime' | 'training' | 'strength' | 'load' | 'hrv' | 'otherWay' | 'run' | 'records'): string => t(`lookBack.kicker.${key}`);
  const text = (fields: Omit<SlideText, 'unit' | 'footnote'> & { unit?: string | null; footnote?: string | null }): SlideText => ({
    unit: null,
    footnote: null,
    ...fields,
    headline: capitalise(fields.headline),
  });
  const yearKicker = t('lookBack.kicker.year', { year });
  switch (slide.kind) {
    case 'opening':
      return text({
        kicker: yearKicker,
        number: String(slide.measured),
        sub: t('lookBack.opening.sub', { days: slide.periodDays }),
        headline: t('lookBack.opening.headline'),
        body: t(`lookBack.opening.body.${slide.source}`),
        footnote: t('lookBack.opening.footnote'),
      });
    case 'shortOpening': {
      const running = isRunning(story, ctx.today);
      return text({
        kicker: yearKicker,
        number: String(slide.spanDays),
        sub: running ? t('lookBack.shortOpening.sub.running', { date: longDate(slide.since, language) }) : t('lookBack.shortOpening.sub.stopped', { since: longDate(slide.since, language), until: longDate(slide.until, language) }),
        headline: t('lookBack.shortOpening.headline', { days: slide.spanDays }),
        body: t('lookBack.shortOpening.body', { measured: slide.measured }),
        footnote: t('lookBack.shortOpening.footnote', { slides: slide.slides }),
      });
    }
    case 'sleep': {
      const halves = Math.floor(slide.meanS / HALF_HOUR_S);
      const hours = Math.floor(halves / 2);
      const base = numberWord(hours, language);
      const half = halves % 2 === 1;
      const numeric = base === String(hours);
      const word = !half ? base : language === 'en' ? `${base} and a half` : numeric ? `${hours},5` : `${base}enhalf`;
      return text({
        kicker: kicker('sleep'),
        number: grouped(Math.floor(slide.totalS / 3_600), language),
        sub: t('lookBack.sleep.sub'),
        headline: t('lookBack.sleep.headline', { word }),
        body: t('lookBack.sleep.body', { mean: hoursMinutes(t, slide.meanS), month: capitalise(monthOf(slide.longestMonth, year, language)) }),
        footnote: t('lookBack.sleep.footnote', { nights: slide.nights }),
      });
    }
    case 'bedtime': {
      const shift = slide.shift;
      let body = t('lookBack.bedtime.body.none', { count: slide.points.length });
      if (shift !== null) {
        const months = monthsOf(shift.first, shift.last, story, ctx);
        const minutes = Math.abs(shift.minutes);
        const kind = minutes <= STEADY_BEDTIME_MIN ? 'steady' : shift.minutes < 0 ? 'earlier' : 'later';
        body = t(`lookBack.bedtime.body.${kind}`, { minutes, limit: STEADY_BEDTIME_MIN, ...months });
      }
      return text({
        kicker: kicker('bedtime'),
        number: formatMinutes(slide.medianMin),
        sub: t('lookBack.bedtime.sub'),
        headline: t('lookBack.bedtime.headline', { clock: clockWords(slide.medianMin, language) }),
        body,
        footnote: t('lookBack.bedtime.footnote'),
      });
    }
    case 'training': {
      const hours = Math.floor(slide.totalS / 3_600);
      return text({
        kicker: kicker('training'),
        number: grouped(hours, language),
        sub: t('lookBack.training.sub'),
        headline: t(hours === 1 ? 'lookBack.training.headline.one' : 'lookBack.training.headline.other', { hours: grouped(hours, language) }),
        body: t(slide.source === 'imported' ? 'lookBack.training.body.imported' : 'lookBack.training.body.band'),
        footnote: t(slide.imported ? 'lookBack.training.footnote.imported' : 'lookBack.training.footnote.list'),
      });
    }
    case 'strength':
      return text({
        kicker: kicker('strength'),
        number: grouped(slide.sets, language),
        sub: t('lookBack.strength.sub'),
        headline: t('lookBack.strength.headline', { sets: grouped(slide.sets, language) }),
        body: t('lookBack.strength.body', { muscle: capitalise(t(`strength.muscle.${slide.topMuscle}`)) }),
        footnote: t('lookBack.strength.footnote', {
          exercise: slide.heaviest.exerciseName,
          weight: weightText(slide.heaviest.weightKg, ctx.units, language),
          reps: slide.heaviest.reps,
          date: longDate(slide.heaviest.day, language),
        }),
      });
    case 'load': {
      const thursday = addDays(slide.weekStart, 3);
      return text({
        kicker: kicker('load'),
        number: String(toDisplayLoad(slide.weekMean)),
        sub: t('lookBack.load.sub'),
        headline: t('lookBack.load.headline', { phase: t(`lookBack.load.phase.${weekPhase(slide.weekStart)}`), month: monthName(thursday, language) }),
        body: t('lookBack.load.body', { week: toDisplayLoad(slide.weekMean), year: toDisplayLoad(slide.yearMean) }),
        footnote: t('lookBack.load.footnote'),
      });
    }
    case 'hrv': {
      const a = Math.round(slide.first.value);
      const b = Math.round(slide.last.value);
      const months = monthsOf(slide.first.month, slide.last.month, story, ctx);
      return text({
        kicker: kicker('hrv'),
        number: formatSigned(b - a, 0, language),
        unit: t('unit.ms'),
        sub: t('lookBack.hrv.sub', months),
        headline: t('lookBack.hrv.headline'),
        body: t('lookBack.hrv.body', { a, b, ...months }),
        footnote: t('lookBack.hrv.footnote'),
      });
    }
    case 'otherWay': {
      const lead = slide.items[0];
      const change = lead === undefined ? null : otherWayChange(lead, ctx);
      const value: OtherWayValue = lead?.value ?? 'restingHr';
      return text({
        kicker: kicker('otherWay'),
        number: change?.number ?? '–',
        unit: change?.unit ?? null,
        sub: lead === undefined ? '' : t(`lookBack.otherWay.sub.${value}`, monthsOf(lead.first.month, lead.last.month, story, ctx)),
        headline: t('lookBack.otherWay.headline'),
        body: slide.items.map((item) => otherWayItem(item, story, ctx)).join(' '),
        footnote: slide.items.length > 2 ? null : t('lookBack.otherWay.footnote'),
      });
    }
    case 'run': {
      const source = sourceKey(slide.source);
      const span = { first: longDate(slide.first, language), last: longDate(slide.last, language) };
      return text({
        kicker: kicker('run'),
        number: String(slide.days),
        sub: t('lookBack.run.sub'),
        headline: t('lookBack.run.headline', { days: slide.days }),
        body: t(source === 'band' ? 'lookBack.run.body.band' : 'lookBack.run.body.mixed', span),
        footnote: t(`lookBack.run.footnote.${source}`),
      });
    }
    case 'records':
      return text({
        kicker: kicker('records'),
        number: String(slide.beats),
        sub: t('lookBack.records.sub'),
        headline: slide.beats === 1 ? t('lookBack.records.headline.one') : t('lookBack.records.headline.other', { count: capitalise(numberWord(slide.beats, language)) }),
        body: slide.earlierYear === null ? t('lookBack.records.body') : t('lookBack.records.bodyYear', { earlier: slide.earlierYear }),
        footnote: t('lookBack.records.footnote'),
      });
    case 'compare': {
      const lead = slide.rows[0];
      const change = lead === undefined ? null : compareChange(lead, ctx);
      const value = lead?.value ?? 'trainingWeek';
      const dir = change?.direction ?? 'same';
      const earlier = slide.earlier;
      return text({
        kicker: t('lookBack.kicker.compare', { year, earlier }),
        number: change?.number ?? '–',
        unit: change?.unit ?? null,
        sub: t(`lookBack.compare.sub.${value}.${dir}`, { earlier }),
        headline: t(`lookBack.compare.headline.${value}.${dir}`, { earlier }),
        body: t(`lookBack.compare.body.${slide.earlierSource}`, { earlier }),
        footnote: slide.left.length === 0 ? null : t('lookBack.compare.footnote', { values: leftList(slide.left, t), earlier }),
      });
    }
    case 'nights': {
      const slept = slide.nights.filter((n) => n.asleepS !== null).length;
      const missing = slide.missing;
      const first = missing[0];
      let footnote: string | null = null;
      if (missing.length === 1 && first !== undefined) footnote = t('lookBack.nights.footnote.one', { date: longDate(first, language) });
      else if (missing.length > 1) footnote = t('lookBack.nights.footnote.other', { count: missing.length });
      return text({
        kicker: kicker('sleep'),
        number: formatHm(slide.meanS),
        sub: t('lookBack.nights.sub'),
        headline: t(slept === 1 ? 'lookBack.nights.headline.one' : 'lookBack.nights.headline.other', { count: slept }),
        body: t('lookBack.nights.body', { longest: hoursMinutes(t, slide.longest.asleepS), date: weekdayDate(slide.longest.day, language), shortest: hoursMinutes(t, slide.shortest.asleepS) }),
        footnote,
      });
    }
    case 'weeks': {
      const pairs = weekPairs(slide);
      const lead = pairs[0];
      const diff = lead === undefined ? null : lead.latest - lead.first;
      const phrases = pairs.map((pair) => t(`lookBack.weeks.phrase.${pair.pick}.${direction(pair.latest - pair.first)}`));
      return text({
        kicker: t('lookBack.kicker.weeks', { first: slide.first.index, latest: slide.latest.index }),
        number: diff === null ? '–' : signedGrouped(diff, language),
        unit: lead === undefined ? null : lead.pick === 'sleep' ? t('lookBack.unit.min') : lead.pick === 'restingHr' ? t('unit.bpm') : t('lookBack.unit.steps'),
        sub: lead === undefined || diff === null ? '' : t(`lookBack.weeks.sub.${lead.pick}.${direction(diff)}`),
        headline: t('lookBack.weeks.headline'),
        body: phrases.length === 0 ? '' : `${capitalise(phrases.join(', '))}.`,
        footnote: t('lookBack.weeks.footnote', { days: LOOK_BACK.minWeekDays }),
      });
    }
    case 'sessions': {
      const running = isRunning(story, ctx.today);
      const count = capitalise(numberWord(slide.count, language));
      const when = running ? 'running' : 'stopped';
      const headline =
        slide.count === 1
          ? t(`lookBack.sessions.headline.${when}.one`)
          : t(`lookBack.sessions.headline.${when}.other`, { count });
      return text({
        kicker: kicker('training'),
        number: String(slide.count),
        sub: t(slide.count === 1 ? 'lookBack.sessions.sub.one' : 'lookBack.sessions.sub.other'),
        headline,
        body: t(slide.imported ? 'lookBack.sessions.bodyImported' : 'lookBack.sessions.body'),
        footnote: slide.strengthSessions === 0 ? null : t(slide.strengthSessions === 1 ? 'lookBack.sessions.footnote.one' : 'lookBack.sessions.footnote.other', { sets: grouped(slide.strengthSets, language), sessions: slide.strengthSessions }),
      });
    }
    case 'close': {
      const running = isRunning(story, ctx.today);
      const headline = !slide.short ? t('lookBack.close.headline.full', { year }) : t(running ? 'lookBack.close.headline.running' : 'lookBack.close.headline.stopped', { days: slide.measured, year });
      return text({
        kicker: yearKicker,
        number: String(year),
        sub: t('lookBack.close.sub', { days: slide.measured, slides: slide.slides }),
        headline,
        body: t('lookBack.close.body'),
      });
    }
  }
}
