import type { Slide, Story } from '@/data/lookBack/types';
import type { Language, Units } from '@/data/types';
import { allTranslations, translate, type TranslationKey, type TranslationParams } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { clockWords, compareRows, numberWord, recordRows, slideText, weekPhase, weekRows, type SlideText } from '@/ui/lookBack/storyText';

import { FULL_SLIDES, SHORT_SLIDES, fullStory, shortStory } from './support/lookBackStories';

const LANGUAGES: readonly Language[] = ['en', 'nl'];

function contextOf(language: Language, today: string = '2026-12-31', units: Units = 'metric') {
  const t: TFunction = (key: TranslationKey, params?: TranslationParams) => translate(language, key, params);
  return { t, language, units, today };
}

function textOf(story: Story, kind: Slide['kind'], language: Language = 'en', today?: string, units?: Units): SlideText {
  const slide = story.slides.find((s) => s.kind === kind);
  if (slide === undefined) throw new Error(`no ${kind} slide`);
  return slideText(slide, story, contextOf(language, today, units));
}

function withSlide(story: Story, slide: Slide): Story {
  return { ...story, slides: story.slides.map((s) => (s.kind === slide.kind ? slide : s)) };
}

describe('number and clock words', () => {
  it('spells 1 to 12 and leaves larger numbers as digits', () => {
    expect(numberWord(6, 'en')).toBe('six');
    expect(numberWord(12, 'en')).toBe('twelve');
    expect(numberWord(1, 'nl')).toBe('één');
    expect(numberWord(12, 'nl')).toBe('twaalf');
    expect(numberWord(13, 'nl')).toBe('13');
    expect(numberWord(13, 'en')).toBe('13');
  });

  it('rounds the bedtime up to the next quarter hour', () => {
    expect(clockWords(1_402, 'en')).toBe('half past eleven');
    expect(clockWords(1_410, 'nl')).toBe('half twaalf');
    expect(clockWords(1_395, 'en')).toBe('quarter past eleven');
    expect(clockWords(1_395, 'nl')).toBe('kwart over elf');
    expect(clockWords(1_380, 'en')).toBe('eleven');
    expect(clockWords(1_380, 'nl')).toBe('elf uur');
    expect(clockWords(1_425, 'en')).toBe('quarter to twelve');
    expect(clockWords(15, 'en')).toBe('quarter past twelve');
    expect(clockWords(15, 'nl')).toBe('kwart over twaalf');
    expect(clockWords(1_436, 'en')).toBe('twelve');
  });

  it('finds the part of the month from the Thursday of the week', () => {
    expect(weekPhase('2026-09-14')).toBe('mid');
    expect(weekPhase('2026-09-07')).toBe('early');
    expect(weekPhase('2026-09-21')).toBe('late');
    expect(weekPhase('2026-09-28')).toBe('early');
  });
});

describe('slide text in English', () => {
  const full = fullStory();
  const short = shortStory();

  it('opens the year and counts the measured days', () => {
    expect(textOf(full, 'opening')).toEqual({
      kicker: '2026, looking back',
      number: '341',
      unit: null,
      sub: 'days measured, out of 365',
      headline: 'Your year, measured.',
      body: 'Every number in this story comes from your band and was worked out on this phone.',
      footnote: 'Tap the right side to go on, the left side to go back.',
    });
  });

  it('names the sources in the opening', () => {
    const opening = (source: 'both' | 'imported'): Slide => ({ kind: 'opening', measured: 341, periodDays: 365, source });
    expect(slideText(opening('both'), full, contextOf('en')).body).toContain('your band and your imported history');
    expect(slideText(opening('imported'), full, contextOf('en')).body).toContain('your imported history');
    expect(slideText(opening('imported'), full, contextOf('en')).body).not.toContain('your band');
  });

  it('floors the sleep headline to the half hour', () => {
    expect(textOf(full, 'sleep')).toMatchObject({ number: '2,390', sub: 'hours asleep', headline: 'About seven hours a night.', body: 'Your average night was 7 h 10. April was your longest month.', footnote: 'From 334 nights. Naps are not counted here.' });
    const sleep = (meanS: number): Slide => ({ kind: 'sleep', totalS: 0, nights: 10, meanS, months: [], longestMonth: 4 });
    expect(slideText(sleep(7 * 3_600 + 1_800 + 59), full, contextOf('en')).headline).toBe('About seven and a half hours a night.');
    expect(slideText(sleep(7 * 3_600 + 1_799), full, contextOf('en')).headline).toBe('About seven hours a night.');
    expect(slideText(sleep(7 * 3_600 + 1_800), full, contextOf('nl')).headline).toBe('Ongeveer zevenenhalf uur per nacht.');
  });

  it('puts the bedtime in words and says how far it moved', () => {
    expect(textOf(full, 'bedtime')).toMatchObject({ number: '23:30', headline: 'In bed by half past eleven.', body: 'Your bedtime moved 25 minutes earlier between January and December.' });
    const bedtime = (minutes: number | null): Slide => ({ kind: 'bedtime', medianMin: 1_410, points: [], shift: minutes === null ? null : { first: 1, last: 12, minutes } });
    expect(slideText(bedtime(30), full, contextOf('en')).body).toBe('Your bedtime moved 30 minutes later between January and December.');
    expect(slideText(bedtime(5), full, contextOf('en')).body).toBe('Your bedtime stayed within 5 minutes between January and December.');
    expect(slideText(bedtime(-5), full, contextOf('en')).body).toBe('Your bedtime stayed within 5 minutes between January and December.');
  });

  it('floors the training hours', () => {
    expect(textOf(full, 'training')).toMatchObject({ number: '212', sub: 'hours of training', headline: '212 hours, all of it counted.', body: 'Band-found, hand-logged and live sessions, each counted once.', footnote: 'Every session is listed under Training.' });
    const training = (imported: boolean, source: 'band' | 'imported' | 'both'): Slide => ({ kind: 'training', totalS: 3_600, sessions: 1, kinds: [], imported, source });
    expect(slideText(training(true, 'imported'), full, contextOf('en'))).toMatchObject({ body: 'Sessions from your imported history, each counted once.', footnote: 'The total includes sessions from your imported history.' });
    expect(slideText(training(true, 'both'), full, contextOf('en'))).toMatchObject({ body: 'Band-found, hand-logged and live sessions, each counted once.', footnote: 'The total includes sessions from your imported history.' });
  });

  it('counts the strength sets and names the heaviest', () => {
    expect(textOf(full, 'strength')).toMatchObject({
      number: '1,860',
      sub: 'sets logged',
      headline: '1,860 sets, set by set.',
      body: 'Counted from what you logged, not guessed from heart rate. Quadriceps got the most sets.',
      footnote: 'Heaviest set: squat, 110 kg × 5, on 9 October.',
    });
    expect(textOf(full, 'strength', 'en', undefined, 'imperial').footnote).toBe('Heaviest set: squat, 242.5 lb × 5, on 9 October.');
  });

  it('names the biggest Load week by the part of the month', () => {
    expect(textOf(full, 'load')).toMatchObject({ number: '81', sub: 'Load in your biggest week', headline: 'Biggest week: mid-September.', body: 'Load averaged 81 that week, and 46 over the year.', footnote: 'Load runs from 0 to 100.' });
  });

  it('compares the first and last month of HRV', () => {
    expect(textOf(full, 'hrv')).toEqual({
      kicker: 'HRV',
      number: '+7',
      unit: 'ms',
      sub: 'HRV, January to December',
      headline: 'HRV, first month against last.',
      body: '54 ms on average in January, 61 ms in December. Measured each night in your sleep.',
      footnote: 'HRV differs a lot between people. This only compares you with you.',
    });
  });

  it('shows what went the other way, as measured', () => {
    expect(textOf(full, 'otherWay')).toEqual({
      kicker: 'Went the other way',
      number: '+3',
      unit: 'bpm',
      sub: 'resting heart rate, January to December',
      headline: 'Some went the other way.',
      body: 'Resting heart rate: 55 bpm in January, 58 in December. Steps fell by 1,200 a day.',
      footnote: 'Shown as measured, night by night.',
    });
  });

  it('words every other-way item', () => {
    const month = (n: number, value: number) => ({ month: n, value, count: 28, source: 'band' as const });
    const slide: Slide = {
      kind: 'otherWay',
      items: [
        { value: 'sleep', first: month(2, 25_800), last: month(11, 24_000) },
        { value: 'training', first: month(2, 3_600), last: month(11, 1_800) },
      ],
      months: [],
    };
    expect(slideText(slide, full, contextOf('en'))).toMatchObject({ number: '−30', unit: 'min', sub: 'sleep a night, February to November', body: 'Sleep fell by 30 min a night. Training fell by 30 min a day.' });
  });

  it('drops the other-way footnote when three or more values went the other way', () => {
    const month = (n: number, value: number) => ({ month: n, value, count: 28, source: 'band' as const });
    const items = ['restingHr', 'sleep', 'steps'] as const;
    const slide: Slide = { kind: 'otherWay', items: items.map((value) => ({ value, first: month(1, 100), last: month(12, 90) })), months: [] };
    expect(slideText(slide, full, contextOf('en')).footnote).toBeNull();
  });

  it('counts the longest run of measured days', () => {
    expect(textOf(full, 'run')).toMatchObject({ kicker: 'Wear', number: '96', sub: 'days in a row, your longest run', headline: '96 days without a gap.', body: 'From 2 June to 5 September the band recorded on every one of those days.', footnote: 'A day counts when the band recorded heart rate or sleep that day.' });
    const run = (source: 'both' | 'imported'): Slide => ({ kind: 'run', days: 20, first: '2026-06-02', last: '2026-06-21', source });
    expect(slideText(run('both'), full, contextOf('en'))).toMatchObject({ body: 'From 2 June to 21 June every one of those days was measured.', footnote: 'A day counts when the band recorded heart rate or sleep, or your imported history has it.' });
  });

  it('spells the number of records and ends the list on the earlier year', () => {
    expect(textOf(full, 'records')).toEqual({
      kicker: 'Your own records',
      number: '6',
      unit: null,
      sub: 'times you beat your best',
      headline: 'Six of your own records.',
      body: 'Each one beat everything you had recorded before, 2025 included.',
      footnote: 'Each record opens the day it was set.',
    });
    const records = (beats: number, earlierYear: number | null): Slide => ({ kind: 'records', beats, rows: [], earlierYear });
    expect(slideText(records(1, null), full, contextOf('en'))).toMatchObject({ headline: 'One of your own records.', body: 'Each one beat everything you had recorded before.' });
    expect(slideText(records(13, null), full, contextOf('en')).headline).toBe('13 of your own records.');
  });

  it('compares the year with the one before', () => {
    expect(textOf(full, 'compare')).toEqual({
      kicker: '2026 against 2025',
      number: '+38',
      unit: '%',
      sub: 'more training a week than 2025',
      headline: 'More training than 2025.',
      body: '2025 comes from your imported history. Only values in it are compared.',
      footnote: 'Strength sets and steps are not in your 2025 data, so they are left out.',
    });
  });

  it('says it when training is the same and leaves the footnote out when nothing was left out', () => {
    const slide: Slide = { kind: 'compare', earlier: 2025, earlierSource: 'both', rows: [{ value: 'trainingWeek', earlier: 10_000, current: 10_010 }], left: [] };
    expect(slideText(slide, full, contextOf('en'))).toMatchObject({
      number: '0',
      sub: 'as much training a week as 2025',
      headline: 'As much training as 2025.',
      body: 'Part of 2025 comes from your imported history. Only values in both years are compared.',
      footnote: null,
    });
    const less: Slide = { kind: 'compare', earlier: 2025, earlierSource: 'band', rows: [{ value: 'trainingWeek', earlier: 20_000, current: 10_000 }], left: [] };
    expect(slideText(less, full, contextOf('en'))).toMatchObject({ number: '−50', sub: 'less training a week than 2025', headline: 'Less training than 2025.', body: 'Only values your 2025 data also has are compared here.' });
  });

  it('leads the comparison with sleep, then resting heart rate, when there is no training', () => {
    const sleep: Slide = { kind: 'compare', earlier: 2025, earlierSource: 'band', rows: [{ value: 'sleep', earlier: 25_200, current: 26_100 }], left: [] };
    expect(slideText(sleep, full, contextOf('en'))).toMatchObject({ number: '+15', unit: 'min', sub: 'more sleep a night than 2025', headline: 'More sleep than 2025.' });
    const heart: Slide = { kind: 'compare', earlier: 2025, earlierSource: 'band', rows: [{ value: 'restingHr', earlier: 57, current: 55 }], left: [] };
    expect(slideText(heart, full, contextOf('en'))).toMatchObject({ number: '−2', unit: 'bpm', sub: 'lower resting heart rate than 2025', headline: 'Lower resting heart rate.' });
  });

  it('shows the three compare rows with the years as columns', () => {
    const slide = full.slides.find((s) => s.kind === 'compare');
    if (slide?.kind !== 'compare') throw new Error('no compare');
    expect(compareRows(slide, contextOf('en'))).toEqual([
      { label: 'Training a week', earlier: '2:57', current: '4:04' },
      { label: 'Sleep a night', earlier: '7:06', current: '7:10' },
      { label: 'Resting HR', earlier: '57', current: '57' },
    ]);
  });

  it('labels and formats the record rows', () => {
    const slide = full.slides.find((s) => s.kind === 'records');
    if (slide?.kind !== 'records') throw new Error('no records');
    expect(recordRows(slide, contextOf('en'))).toEqual([
      { label: 'Longest ride', detail: '14 August', value: '74 km', day: '2026-08-14' },
      { label: 'Most steps in a day', detail: '3 May', value: '28,410', day: '2026-05-03' },
      { label: 'Longest sleep', detail: '6 April', value: '9 h 52', day: '2026-04-06' },
    ]);
    const other: Slide = {
      kind: 'records',
      beats: 2,
      rows: [
        { type: 'session', kind: 'padel', measure: 'time', value: 5_400, day: '2026-03-01' },
        { type: 'set', exerciseName: 'squat', weightKg: 110, reps: 5, day: '2026-10-09' },
        { type: 'session', kind: 'running', measure: 'distance', value: 12_345, day: '2026-03-02' },
      ],
      earlierYear: null,
    };
    if (other.kind !== 'records') throw new Error();
    expect(recordRows(other, contextOf('en')).map((r) => [r.label, r.value])).toEqual([
      ['Longest Padel session', '1 h 30'],
      ['Heaviest set', '110 kg × 5'],
      ['Longest run', '12.3 km'],
    ]);
    expect(recordRows(other, contextOf('en', '2026-12-31', 'imperial'))[2]?.value).toBe('7.7 mi');
  });

  it('opens the short story with the days since the start while it runs', () => {
    expect(textOf(short, 'shortOpening', 'en', '2026-12-31')).toEqual({
      kicker: '2026, looking back',
      number: '26',
      unit: null,
      sub: 'days since 6 December',
      headline: 'Your first 26 days.',
      body: '25 of them measured. This story looks at nights and weeks, not months.',
      footnote: '5 slides. A longer story comes as your history grows.',
    });
  });

  it('gives the range of a short story that stopped', () => {
    expect(textOf(short, 'shortOpening', 'en', '2027-02-10').sub).toBe('days, 6 December to 31 December');
    const stale = withSlide(short, { kind: 'shortOpening', spanDays: 20, since: '2026-12-06', until: '2026-12-25', measured: 18, slides: 5 });
    expect(textOf(stale, 'shortOpening', 'en', '2026-12-31').sub).toBe('days, 6 December to 25 December');
    const near = withSlide(short, { kind: 'shortOpening', spanDays: 24, since: '2026-12-06', until: '2026-12-29', measured: 22, slides: 5 });
    expect(textOf(near, 'shortOpening', 'en', '2026-12-31').sub).toBe('days since 6 December');
  });

  it('shows the nights of a short story', () => {
    expect(textOf(short, 'nights')).toEqual({
      kicker: 'Sleep',
      number: '7:02',
      unit: null,
      sub: 'on an average night',
      headline: '25 nights, one by one.',
      body: 'Your longest was 8 h 40, on Saturday 19 December. Your shortest was 5 h 15.',
      footnote: 'One night is missing: no sleep was recorded on 18 December.',
    });
    const many = (missing: readonly string[]): Slide => ({ kind: 'nights', meanS: 25_000, nights: [{ day: '2026-12-06', asleepS: 25_000 }], longest: { day: '2026-12-06', asleepS: 25_000 }, shortest: { day: '2026-12-06', asleepS: 25_000 }, missing });
    expect(slideText(many(['2026-12-07', '2026-12-08', '2026-12-09']), short, contextOf('en')).footnote).toBe('3 nights are missing.');
    expect(slideText(many([]), short, contextOf('en')).footnote).toBeNull();
  });

  it('compares the first week with the latest', () => {
    expect(textOf(short, 'weeks')).toEqual({
      kicker: 'Week 1 against week 4',
      number: '+27',
      unit: 'min',
      sub: 'more sleep a night',
      headline: 'First week against latest.',
      body: 'More sleep, a lower resting heart rate, fewer steps.',
      footnote: 'Weeks with at least 5 measured days are compared.',
    });
  });

  it('says the same when a weekly value rounds equal', () => {
    const slide: Slide = {
      kind: 'weeks',
      first: { start: '2026-12-07', index: 1, sleepS: 25_800, restingHr: 60.2, steps: 7_900 },
      latest: { start: '2026-12-14', index: 2, sleepS: 25_820, restingHr: 59.8, steps: 7_940 },
    };
    expect(slideText(slide, short, contextOf('en'))).toMatchObject({ number: '0', body: 'The same sleep, the same resting heart rate, the same steps.' });
    expect(weekRows(slide, contextOf('en'))).toEqual([
      { label: 'Sleep a night', first: '7:10', latest: '7:10' },
      { label: 'Resting HR', first: '60', latest: '60' },
      { label: 'Steps a day', first: '7,900', latest: '7,900' },
    ]);
  });

  it('counts the sessions and the strength sets', () => {
    expect(textOf(short, 'sessions', 'en', '2026-12-31')).toEqual({
      kicker: 'Training',
      number: '9',
      unit: null,
      sub: 'sessions',
      headline: 'Nine sessions so far.',
      body: 'Found by the band, logged by hand or recorded live, each counted once.',
      footnote: 'Strength: 96 sets logged in 3 sessions.',
    });
    expect(textOf(short, 'sessions', 'en', '2027-03-01').headline).toBe('Nine sessions.');
    const imported = withSlide(short, { kind: 'sessions', count: 9, kinds: [], imported: true, strengthSets: 0, strengthSessions: 0 });
    expect(textOf(imported, 'sessions', 'en', '2026-12-31')).toMatchObject({ body: 'Found by the band, logged by hand or recorded live, each counted once. Some come from your imported history.', footnote: null });
  });

  it('closes both stories with the year as the big number', () => {
    expect(textOf(full, 'close')).toEqual({ kicker: '2026, looking back', number: '2026', unit: null, sub: '341 days, 12 slides', headline: 'That was 2026.', body: 'Kept under You, Looking back. It stays on this phone.', footnote: null });
    expect(textOf(short, 'close', 'en', '2026-12-31')).toMatchObject({ number: '2026', sub: '25 days, 5 slides', headline: '25 days so far.' });
    expect(textOf(short, 'close', 'en', '2027-03-01').headline).toBe('25 days in 2026.');
  });
});

describe('slide text in Dutch', () => {
  const full = fullStory();
  const short = shortStory();

  it('opens the year in plain Dutch', () => {
    expect(textOf(full, 'opening', 'nl')).toMatchObject({ kicker: '2026, terugkijken', number: '341', sub: 'dagen gemeten, van de 365', headline: 'Jouw jaar, gemeten.' });
  });

  it('writes the bedtime, the biggest Load week and the record count', () => {
    expect(textOf(full, 'bedtime', 'nl')).toMatchObject({ headline: 'Om half twaalf in bed.', body: 'Je bedtijd schoof 25 minuten eerder tussen januari en december.' });
    expect(textOf(full, 'load', 'nl').headline).toBe('Zwaarste week: half september.');
    expect(textOf(full, 'records', 'nl').headline).toBe('Zes eigen records.');
    expect(textOf(full, 'strength', 'nl').number).toBe('1.860');
  });

  it('writes the short story', () => {
    expect(textOf(short, 'shortOpening', 'nl', '2026-12-31')).toMatchObject({ sub: 'dagen sinds 6 december', headline: 'Je eerste 26 dagen.' });
    expect(textOf(short, 'sessions', 'nl', '2026-12-31').headline).toBe('Negen sessies tot nu toe.');
    expect(textOf(short, 'nights', 'nl').body).toBe('Je langste was 8 u 40, op zaterdag 19 december. Je kortste was 5 u 15.');
  });
});

describe('every slide text', () => {
  const FORBIDDEN = /sick|illness|diagnos|detect|advice|advise|ziek|diagnose|advies|baseline|algorithm/i;
  const stories: ReadonlyArray<readonly [string, Story, readonly Slide[]]> = [
    ['full', fullStory(), FULL_SLIDES],
    ['short', shortStory(), SHORT_SLIDES],
  ];

  it.each(LANGUAGES.flatMap((language) => stories.map(([name, story, slides]) => [language, name, story, slides] as const)))('has no empty field and no forbidden word (%s, %s)', (language, _name, story, slides) => {
    for (const slide of slides) {
      const text = slideText(slide, story, contextOf(language));
      const fields = [text.kicker, text.number, text.sub, text.headline, text.body, text.unit ?? '', text.footnote ?? ''].join(' ');
      expect([slide.kind, text.kicker.trim()]).not.toEqual([slide.kind, '']);
      expect([slide.kind, text.headline.trim()]).not.toEqual([slide.kind, '']);
      expect([slide.kind, fields.match(FORBIDDEN)]).toEqual([slide.kind, null]);
      expect([slide.kind, fields.match(/\{\w+\}|undefined|NaN/)]).toEqual([slide.kind, null]);
    }
  });
});

describe('numbers in the copy', () => {
  const ALLOWED = new Set(['lookBack.load.footnote']);
  const singular = (key: string): boolean => /(One|\.one)$/.test(key);

  it.each(LANGUAGES)('types no number into a Looking back string (%s): thresholds come in through placeholders', (language) => {
    const typed = Object.entries(allTranslations[language])
      .filter(([key]) => key.startsWith('lookBack.') && !ALLOWED.has(key) && !singular(key))
      .filter(([, value]) => /\d/.test(value.replace(/\{[^}]*\}/g, '')))
      .map(([key]) => key);
    expect(typed).toEqual([]);
  });
});

describe('Dutch image switches', () => {
  it('calls the dates switch Datums', () => {
    expect(translate('nl', 'lookBack.image.dates')).toBe('Datums');
    expect(Object.entries(allTranslations.nl).filter(([key, value]) => key.startsWith('lookBack.image.') && /\bData\b/.test(value))).toEqual([]);
  });
});
