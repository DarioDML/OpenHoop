import { inYearStoryWindow, loadYearStoryFact, yearStoryFact } from '@/data/lookBack/notice';
import type { LookBackInput } from '@/data/lookBack/types';

import { bandDays, inputOf, richInput } from './support/lookBackData';

const DECEMBER_27 = new Date(2026, 11, 27, 8, 0);

describe('the year story fact for the planner', () => {
  it('has a window from three days before 27 December to 31 January', () => {
    expect(inYearStoryWindow(new Date(2026, 11, 20, 12, 0))).toBe(false);
    expect(inYearStoryWindow(new Date(2026, 11, 23, 23, 59))).toBe(false);
    expect(inYearStoryWindow(new Date(2026, 11, 24, 0, 0))).toBe(true);
    expect(inYearStoryWindow(new Date(2027, 0, 31, 23, 0))).toBe(true);
    expect(inYearStoryWindow(new Date(2027, 1, 1, 0, 0))).toBe(false);
    expect(inYearStoryWindow(new Date(2026, 6, 1, 12, 0))).toBe(false);
  });

  it('counts the slides and the days measured of a full story', () => {
    expect(yearStoryFact(richInput(), new Date(2027, 0, 2, 8, 0))).toEqual({ year: 2026, slides: 12, days: 341, short: false });
    expect(yearStoryFact(richInput(), DECEMBER_27)).toMatchObject({ year: 2026, days: 337, short: false });
  });

  it('counts the days a short story spans', () => {
    const input = inputOf({ days: bandDays('2026-12-06', '2026-12-31', { gaps: ['2026-12-18'] }) });
    expect(yearStoryFact(input, new Date(2026, 11, 31, 8, 0))).toEqual({ year: 2026, slides: 4, days: 26, short: true });
  });

  it('uses the previous year in January', () => {
    expect(yearStoryFact(richInput(), new Date(2027, 0, 5, 8, 0))).toMatchObject({ year: 2026, short: false });
  });

  it('gives nothing below 14 measured days', () => {
    const input = inputOf({ days: bandDays('2026-12-15', '2026-12-26') });
    expect(yearStoryFact(input, DECEMBER_27)).toBeNull();
  });

  it('loads the input only inside the window and only while the story is on', async () => {
    const load = jest.fn(async (): Promise<LookBackInput> => richInput());
    expect(await loadYearStoryFact(new Date(2026, 11, 20, 12, 0), true, load)).toBeNull();
    expect(await loadYearStoryFact(DECEMBER_27, false, load)).toBeNull();
    expect(load).not.toHaveBeenCalled();
    expect(await loadYearStoryFact(DECEMBER_27, true, load)).toMatchObject({ year: 2026 });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('gives nothing when the input cannot be loaded', async () => {
    expect(await loadYearStoryFact(DECEMBER_27, true, async () => Promise.reject(new Error('unreadable')))).toBeNull();
  });
});
