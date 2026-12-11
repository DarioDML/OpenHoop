import { buildYearStory, storyYears } from '@/data/lookBack/buildYearStory';
import { yearPeriod } from '@/data/lookBack/periods';

import { FULL_GAPS, bandDays, importedDays, inputOf } from './support/lookBackData';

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
