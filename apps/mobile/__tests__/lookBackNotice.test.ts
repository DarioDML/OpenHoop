import { YEAR_STORY_LOAD_LIMIT_MS, inYearStoryWindow, planAlertsWithYearStory, yearStoryAnswer, yearStoryFact } from '@/data/lookBack/notice';
import type { LookBackInput } from '@/data/lookBack/types';
import type { NotificationPrefs } from '@/data/userData';
import type { Alert, PlanInput } from '@/lib/notificationPlan';

import { FULL_GAPS, bandDays, inputOf, richInput } from './support/lookBackData';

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

  it('is built for the previous year in January, not the new one', () => {
    const input = inputOf({ days: [...bandDays('2026-01-01', '2026-12-31', { gaps: FULL_GAPS }), ...bandDays('2027-01-01', '2027-01-20')] });
    const fact = yearStoryFact(input, new Date(2027, 0, 25, 8, 0));
    expect(fact).toMatchObject({ year: 2026, short: false, slides: 7 });
    expect(fact?.days).toBeGreaterThan(330);
  });

  it('gives nothing in January when the previous year has 13 measured days', () => {
    const input = inputOf({ days: [...bandDays('2026-12-19', '2026-12-31'), ...bandDays('2027-01-01', '2027-01-20')] });
    expect(yearStoryFact(input, new Date(2027, 0, 25, 8, 0))).toBeNull();
  });

  it('gives nothing below 14 measured days', () => {
    const input = inputOf({ days: bandDays('2026-12-15', '2026-12-26') });
    expect(yearStoryFact(input, DECEMBER_27)).toBeNull();
  });

  it('answers none outside the window and while the story is off, without loading', async () => {
    const load = jest.fn(async (): Promise<LookBackInput> => richInput());
    expect(await yearStoryAnswer(new Date(2026, 11, 20, 12, 0), true, load)).toEqual({ state: 'none' });
    expect(await yearStoryAnswer(DECEMBER_27, false, load)).toEqual({ state: 'none' });
    expect(load).not.toHaveBeenCalled();
  });

  it('answers with the fact, or none when the year has too few days', async () => {
    expect(await yearStoryAnswer(DECEMBER_27, true, async () => richInput())).toMatchObject({ state: 'fact', fact: { year: 2026 } });
    expect(await yearStoryAnswer(DECEMBER_27, true, async () => inputOf({ days: bandDays('2026-12-15', '2026-12-26') }))).toEqual({ state: 'none' });
  });

  it('answers unknown when the input cannot be loaded', async () => {
    expect(await yearStoryAnswer(DECEMBER_27, true, async () => Promise.reject(new Error('unreadable')))).toEqual({ state: 'unknown' });
    expect(
      await yearStoryAnswer(DECEMBER_27, true, () => {
        throw new Error('unreadable');
      }),
    ).toEqual({ state: 'unknown' });
  });

  it('answers unknown when the load takes longer than the limit', async () => {
    jest.useFakeTimers();
    try {
      const answer = yearStoryAnswer(DECEMBER_27, true, () => new Promise<LookBackInput>(() => undefined));
      await jest.advanceTimersByTimeAsync(YEAR_STORY_LOAD_LIMIT_MS - 1);
      let settled = false;
      void answer.then(() => {
        settled = true;
      });
      await Promise.resolve();
      expect(settled).toBe(false);
      await jest.advanceTimersByTimeAsync(1);
      expect(await answer).toEqual({ state: 'unknown' });
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('planning with the year story', () => {
  const PREFS: NotificationPrefs = { enabled: true, morningDigest: true, syncProblems: false, goals: false, quietStart: '22:00', quietEnd: '07:00' };
  const NOW = new Date(2026, 11, 26, 12, 0);
  const SCHEDULED: Alert = { kind: 'yearStory', id: 'year-story:2026', at: new Date(2026, 11, 27, 7, 0).getTime(), year: 2026, slides: 12, days: 341, short: false };
  const base = (prefs: NotificationPrefs = PREFS, pending: Alert[] = [SCHEDULED]): Omit<PlanInput, 'yearStory'> => ({ now: NOW, prefs, pending, sent: [], factsFor: () => null, lastSyncAt: null, watchBand: false });
  const kinds = (alerts: Alert[]): string[] => alerts.map((alert) => alert.kind);

  it('does not load when the year story is off, its notice is off, notifications are off, or it is outside the window', async () => {
    const load = jest.fn(async (): Promise<LookBackInput> => richInput());
    await planAlertsWithYearStory(base(), false, load);
    await planAlertsWithYearStory(base({ ...PREFS, yearStoryReady: false }), true, load);
    await planAlertsWithYearStory(base({ ...PREFS, enabled: false }), true, load);
    await planAlertsWithYearStory({ ...base(), now: new Date(2026, 5, 1, 12, 0) }, true, load);
    expect(load).not.toHaveBeenCalled();
  });

  it('plans the notice from the story', async () => {
    const planned = await planAlertsWithYearStory(base(PREFS, []), true, async () => richInput());
    expect(planned.find((alert) => alert.kind === 'yearStory')).toMatchObject({ id: 'year-story:2026', at: SCHEDULED.at });
  });

  it('plans the other kinds and keeps a scheduled notice when the load throws', async () => {
    const planned = await planAlertsWithYearStory(base(), true, async () => Promise.reject(new Error('unreadable')));
    expect(kinds(planned)).toContain('digest');
    expect(planned).toContainEqual(SCHEDULED);
  });

  it('gives up after the limit, plans the other kinds and keeps a scheduled notice', async () => {
    jest.useFakeTimers();
    try {
      const planning = planAlertsWithYearStory(base(), true, () => new Promise<LookBackInput>(() => undefined));
      await jest.advanceTimersByTimeAsync(YEAR_STORY_LOAD_LIMIT_MS);
      const planned = await planning;
      expect(kinds(planned)).toContain('digest');
      expect(planned).toContainEqual(SCHEDULED);
    } finally {
      jest.useRealTimers();
    }
  });

  it('drops a scheduled notice when the year story is switched off, or its notice, or notifications as a whole', async () => {
    const load = async (): Promise<LookBackInput> => richInput();
    expect(kinds(await planAlertsWithYearStory(base(), false, load))).not.toContain('yearStory');
    expect(kinds(await planAlertsWithYearStory(base({ ...PREFS, yearStoryReady: false }), true, load))).not.toContain('yearStory');
    expect(await planAlertsWithYearStory(base({ ...PREFS, enabled: false }), true, load)).toEqual([]);
  });
});
