import { buildYearStory, storyYears } from '@/data/lookBack/buildYearStory';
import { yearPeriod } from '@/data/lookBack/periods';
import { bedtimeSlide, sleepSlide } from '@/data/lookBack/slides';
import { mergeStoryDays } from '@/data/lookBack/storyDays';

import { FULL_GAPS, bandDays, importedDays, inputOf, sourcesOf } from './support/lookBackData';

const fullYear = () => inputOf({ days: bandDays('2026-01-01', '2026-12-31', { gaps: FULL_GAPS }) });

describe('which story and its month dials', () => {
  it('makes no story under 14 measured days', () => {
    expect(buildYearStory(inputOf({ days: bandDays('2026-06-01', '2026-06-13') }), 2026, '2026-06-30')).toBeNull();
    expect(buildYearStory(inputOf({ days: bandDays('2026-06-01', '2026-06-14') }), 2026, '2026-06-30')).not.toBeNull();
  });

  it('makes the short story when days fall in fewer than 3 months', () => {
    const input = inputOf({ days: bandDays('2026-12-06', '2026-12-31', { gaps: ['2026-12-18'] }) });
    const story = buildYearStory(input, 2026, '2026-12-31');
    expect(story?.short).toBe(true);
    expect(story?.slides[0]).toMatchObject({ kind: 'shortOpening', spanDays: 26, since: '2026-12-06', measured: 25 });
  });

  it('fills the dials from the first measured day on', () => {
    const input = inputOf({ days: bandDays('2026-12-06', '2026-12-31', { gaps: ['2026-12-18'] }) });
    const story = buildYearStory(input, 2026, '2026-12-31');
    expect(story?.dials).toHaveLength(12);
    expect(story?.dials[11]).toMatchObject({ month: 12, days: 31, counted: 26, measured: 25, gaps: [18] });
    expect(story?.dials[0]).toMatchObject({ counted: 0, measured: 0, gaps: [] });
  });

  it('opens a full year with 341 of 365 days', () => {
    const story = buildYearStory(fullYear(), 2026, '2027-01-02');
    expect(story?.short).toBe(false);
    expect(story?.slides[0]).toMatchObject({ kind: 'opening', measured: 341, periodDays: 365, source: 'band' });
    expect(story?.dials.map((d) => d.measured)).toEqual([29, 26, 28, 28, 24, 29, 31, 31, 29, 30, 30, 26]);
    expect(story?.dials[8]?.gaps).toEqual([6]);
  });

  it('covers the current year up to today', () => {
    const story = buildYearStory(fullYear(), 2026, '2026-12-27');
    expect(story?.slides[0]).toMatchObject({ kind: 'opening', periodDays: 361 });
    expect(story?.dials[11]).toMatchObject({ counted: 27 });
    expect(story?.lastDay).toBe('2026-12-27');
  });

  it('ends with a close that counts its own slides', () => {
    const story = buildYearStory(fullYear(), 2026, '2027-01-02');
    const last = story?.slides[story.slides.length - 1];
    expect(last).toEqual({ kind: 'close', measured: 341, short: false, slides: story?.slides.length });
  });

  it('tags a story built from both sources', () => {
    const input = inputOf({ days: bandDays('2026-03-01', '2026-06-30'), vendor: importedDays('2026-01-01', '2026-02-28') });
    const story = buildYearStory(input, 2026, '2026-12-31');
    expect(story?.source).toBe('both');
    expect(story?.slides[0]).toMatchObject({ kind: 'opening', source: 'both' });
  });

  it('lists the years with a measured day, newest first, up to today', () => {
    const input = inputOf({ days: bandDays('2025-12-20', '2026-03-05') });
    expect(storyYears(input, '2026-12-31')).toEqual([2026, 2025]);
    expect(storyYears(input, '2026-01-05')).toEqual([2026, 2025]);
    expect(storyYears(input, '2025-12-25')).toEqual([2025]);
  });

  it('bounds the year at today or 31 December', () => {
    expect(yearPeriod(2026, '2026-12-27')).toEqual({ first: '2026-01-01', last: '2026-12-27', days: 361 });
    expect(yearPeriod(2026, '2027-01-02')).toEqual({ first: '2026-01-01', last: '2026-12-31', days: 365 });
  });
});

describe('sleep and bedtime slides', () => {
  const noSleep = ['2026-02-02', '2026-02-03', '2026-02-04', '2026-02-05', '2026-02-06', '2026-02-07', '2026-02-08'];
  const sleepDays = () =>
    mergeStoryDays(
      sourcesOf({
        days: bandDays('2026-01-01', '2026-12-31', {
          gaps: FULL_GAPS,
          noSleep,
          values: (day) => (day.startsWith('2026-04') ? { asleepS: 27_240 } : {}),
        }),
      }),
    );

  it('adds up hours asleep from nights only', () => {
    const slide = sleepSlide(sleepDays());
    if (slide?.kind !== 'sleep') throw new Error('no sleep slide');
    expect(slide.nights).toBe(334);
    expect(slide.months[3]).toBe(27_240);
    expect(slide.longestMonth).toBe(4);
    expect(slide.months[1]).toBe(25_800);
    const april = 28;
    expect(slide.totalS).toBe(27_240 * april + 25_800 * (334 - april));
    expect(slide.meanS).toBeCloseTo(slide.totalS / 334, 6);
  });

  it('leaves the sleep slide out without a night', () => {
    expect(sleepSlide([])).toBeNull();
    expect(sleepSlide(mergeStoryDays(sourcesOf({ days: bandDays('2026-01-01', '2026-01-05', { noSleep: ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04', '2026-01-05'] }) })))).toBeNull();
  });

  it('gives the middle bedtime and how it moved', () => {
    const days = mergeStoryDays(sourcesOf({ days: bandDays('2026-01-01', '2026-12-31', { gaps: FULL_GAPS, values: (day) => (day.startsWith('2026-12') ? { bed: 1385 } : {}) }) }));
    const slide = bedtimeSlide(days);
    if (slide?.kind !== 'bedtime') throw new Error('no bedtime slide');
    expect(slide.medianMin).toBe(1410);
    expect(slide.shift).toEqual({ first: 1, last: 12, minutes: -25 });
    expect(slide.points).toHaveLength(341);
    expect(slide.points[0]).toEqual({ day: '2026-01-01', fromNoonMin: 690 });
  });

  it('leaves bedtime out under 14 nights', () => {
    expect(bedtimeSlide(mergeStoryDays(sourcesOf({ days: bandDays('2026-01-01', '2026-01-13') })))).toBeNull();
    expect(bedtimeSlide(mergeStoryDays(sourcesOf({ days: bandDays('2026-01-01', '2026-01-14') })))).not.toBeNull();
  });

  it('does not set a first month from imported history against a last month from the band', () => {
    const days = mergeStoryDays(sourcesOf({ vendor: importedDays('2026-01-01', '2026-01-20', { values: () => ({ bed: 1350 }) }), days: bandDays('2026-06-01', '2026-06-20') }));
    const slide = bedtimeSlide(days);
    if (slide?.kind !== 'bedtime') throw new Error('no bedtime slide');
    expect(slide.shift).toBeNull();
  });

  it('puts both sources into one story', () => {
    const story = buildYearStory(inputOf({ days: bandDays('2026-03-01', '2026-06-30'), vendor: importedDays('2026-01-01', '2026-02-28') }), 2026, '2026-12-31');
    expect(story?.slides.map((s) => s.kind)).toEqual(['opening', 'sleep', 'bedtime', 'close']);
  });
});
