import { buildFeelingSummary, buildSystemPrompt } from '@/coach/context';
import { addDays } from '@/data/derived';
import { feelingFirst, FEELING_FIRST_DAYS, lastEasyDay, NO_FEELING_LOGS, type FeelingLogs } from '@/data/feelingFirst';
import { LOAD_DAY_MIN } from '@/data/activityDerived';
import { createFixtureDays } from '@/data/fixtureSource';
import { aimAt } from '@/data/loadDerived';
import type { Journal } from '@/data/journalTrends';
import { loadAimRange } from '@/data/readinessDerived';
import { parseUserData } from '@/data/userData';
import { defaultPlan, planAdvice, planWeek, type PlanWeek, type WeeklyPlan } from '@/data/weeklyPlan';
import { goalFacts } from '@/lib/notificationPlan';
import { translate } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { briefSummary, morningPlan } from '@/ui/daily/briefText';

import { FIXTURE_NOW } from './support/appData';

function logs(journal: Journal, feelingWellDay: string | null = null): FeelingLogs {
  return { journal, feelingWellDay };
}

describe('feelingFirst', () => {
  it('is null without a matching yes', () => {
    expect(feelingFirst(NO_FEELING_LOGS, '2026-03-10')).toBeNull();
    expect(feelingFirst(logs({ '2026-03-10': { 'feeling-ill': false, alcohol: true } }), '2026-03-10')).toBeNull();
  });

  it('finds a yes on the day itself and on each of the three days after it', () => {
    const journal = logs({ '2026-03-10': { fever: true } });
    expect(feelingFirst(journal, '2026-03-10')).toEqual({ questionId: 'fever', labelKey: 'journal.b.fever', phraseKey: 'brief.feeling.fever', day: '2026-03-10', daysAgo: 0 });
    expect([11, 12, 13].map((date) => feelingFirst(journal, `2026-03-${date}`)?.daysAgo)).toEqual([1, 2, 3]);
  });

  it('ends after the third day', () => {
    expect(FEELING_FIRST_DAYS).toBe(3);
    const feeling = feelingFirst(logs({ '2026-03-10': { 'cold-flu': true } }), '2026-03-11');
    if (feeling === null) throw new Error('expected an easy day');
    expect(lastEasyDay(feeling)).toBe('2026-03-13');
    expect(feelingFirst(logs({ '2026-03-10': { 'cold-flu': true } }), '2026-03-14')).toBeNull();
  });

  it('ignores logs after the day', () => {
    expect(feelingFirst(logs({ '2026-03-11': { 'feeling-ill': true } }), '2026-03-10')).toBeNull();
  });

  it('takes the most recent day first, then illness before injury', () => {
    const journal = logs({ '2026-03-08': { fever: true }, '2026-03-09': { injury: true, 'feeling-ill': true } });
    expect(feelingFirst(journal, '2026-03-10')).toMatchObject({ questionId: 'feeling-ill', day: '2026-03-09' });
  });

  it('counts a positive count as yes', () => {
    expect(feelingFirst(logs({ '2026-03-10': { injury: 1 } }), '2026-03-10')?.questionId).toBe('injury');
    expect(feelingFirst(logs({ '2026-03-10': { injury: 0 } }), '2026-03-10')).toBeNull();
  });
});

describe('feeling well again', () => {
  const journal: Journal = { '2026-03-09': { fever: true } };

  it('ends the easy days on the day it is pressed', () => {
    expect(feelingFirst(logs(journal, '2026-03-10'), '2026-03-10')).toBeNull();
    expect(feelingFirst(logs(journal, '2026-03-10'), '2026-03-11')).toBeNull();
  });

  it('keeps the days before the press easy', () => {
    expect(feelingFirst(logs(journal, '2026-03-11'), '2026-03-10')?.daysAgo).toBe(1);
  });

  it('ignores a log made on the day of the press', () => {
    expect(feelingFirst(logs({ '2026-03-10': { injury: true } }, '2026-03-10'), '2026-03-10')).toBeNull();
    expect(feelingFirst(logs({ '2026-03-10': { injury: true } }, '2026-03-10'), '2026-03-12')).toBeNull();
  });

  it('starts the three days again after a later log', () => {
    const again = logs({ ...journal, '2026-03-11': { injury: true } }, '2026-03-10');
    expect(feelingFirst(again, '2026-03-11')).toMatchObject({ questionId: 'injury', daysAgo: 0 });
    expect(feelingFirst(again, '2026-03-14')?.daysAgo).toBe(3);
    expect(feelingFirst(again, '2026-03-15')).toBeNull();
  });

  it('keeps only a real date when the data is read', () => {
    const read = (feelingWellDay: unknown): string | null => parseUserData(JSON.stringify({ feelingWellDay })).feelingWellDay;
    expect(read('2026-03-10')).toBe('2026-03-10');
    expect([read('2026-02-30'), read('yesterday'), read(20260310), read(undefined)]).toEqual([null, null, null, null]);
  });
});

describe('easy days in the weekly load-day goal', () => {
  const base = createFixtureDays(FIXTURE_NOW).at(-1);
  if (base === undefined) throw new Error('fixture has no days');
  const record = (day: string, load: number) => ({ ...base, day, load: { ...base.load, value: load, reason: null }, loadSoFar: null });
  const plan: WeeklyPlan = { ...defaultPlan(null), goals: ['loadDays'], loadDays: 3 };
  const week = (feelings: FeelingLogs, days = [record('2026-11-23', 0), record('2026-11-24', 0), record('2026-11-25', 0)]) =>
    ({ days, sessions: [], activities: [], steps: [], logs: feelings, today: '2026-11-25', nowS: FIXTURE_NOW.getTime() / 1000, tzOffsetS: 0 });
  const goal = (feelings: FeelingLogs, days?: ReturnType<typeof record>[]) => planWeek(plan, week(feelings, days)).goals[0];

  it('lowers the target by one for each easy day of the week', () => {
    expect(goal(NO_FEELING_LOGS)?.target).toBe(3);
    expect(goal(logs({ '2026-11-30': { fever: true } }))?.target).toBe(3);
    expect(goal(logs({ '2026-11-20': { fever: true } }))?.target).toBe(2);
    expect(goal(logs({ '2026-11-21': { fever: true } }))).toMatchObject({ target: 1, left: 1, state: 'onTrack' });
  });

  it('never goes below zero', () => {
    expect(goal(logs({ '2026-11-23': { fever: true } }))).toMatchObject({ target: 0, left: 0, state: 'met' });
  });

  it('does not count a load day or a miss on an easy day', () => {
    const hard = [record('2026-11-23', LOAD_DAY_MIN), record('2026-11-24', 0), record('2026-11-25', LOAD_DAY_MIN)];
    const result = goal(logs({ '2026-11-21': { fever: true } }), hard);
    expect(result).toMatchObject({ done: 1, target: 1, state: 'met' });
    expect(result?.dots.slice(0, 3)).toEqual(['none', 'none', 'hit']);
  });

  it('gets the target back when the easy days end', () => {
    expect(goal(logs({ '2026-11-24': { fever: true } }, '2026-11-25'))?.target).toBe(2);
  });

  it('raises no goal alert when there was nothing to reach', () => {
    expect(goalFacts(plan, week(logs({ '2026-11-23': { fever: true } })))).toEqual([]);
  });
});

describe('feeling first in advice', () => {
  const t: TFunction = (key, params) => translate('en', key, params);
  const fixture = createFixtureDays(FIXTURE_NOW);
  const index = fixture.length - 1;
  const last = fixture[index];
  if (last === undefined) throw new Error('fixture has no days');
  const days = [...fixture.slice(0, index), { ...last, readiness: { ...last.readiness, value: 80 }, readinessCalibrating: false }];
  const today = last.day;
  const ill = logs({ [addDays(today, -1)]: { 'feeling-ill': true } });

  it('keeps the lower half of the load band whatever readiness says', () => {
    const band = { mean: 10, low: 6, high: 14, count: 10 };
    expect(loadAimRange(band, 80, true)).toEqual({ low: 6, high: 10 });
    expect(loadAimRange(band, null, true)).toEqual({ low: 6, high: 10 });
    expect(loadAimRange(band, 80)).toEqual({ low: 10, high: 14 });
    const easy = aimAt(days, index, ill);
    const usual = aimAt(days, index, NO_FEELING_LOGS);
    if (easy === null || usual === null) throw new Error('fixture has no load band');
    expect(easy.high).toBeLessThanOrEqual(usual.low);
  });

  it('leads the morning plan with how you feel', () => {
    const plan = morningPlan(t, 'en', days, index, ill, null);
    expect(plan[0]?.id).toBe('feeling');
    expect(plan[0]?.title).toBe('Keep today easy');
    expect(plan[0]?.reason).toMatch(/^You logged feeling ill on Tue,? 24 Nov, so today is day 1 of 3 easy days\. Readiness: /);
    expect(plan[0]?.reason).toContain('80');
    expect(plan[0]?.href).toBeNull();
    expect(morningPlan(t, 'en', days, index, NO_FEELING_LOGS, null)[0]?.title).toBe('Go for a harder day');
  });

  it('says so in the short summary', () => {
    expect(briefSummary(t, 'en', days, index, ill)[0]).toBe('You logged feeling ill, so keep today easy, day 1 of 3.');
    expect(briefSummary(t, 'en', days, index, logs({ [today]: { injury: true } }))[0]).toBe('You logged an injury, so keep today easy.');
    expect(briefSummary(t, 'en', days, index, NO_FEELING_LOGS)[0]).toBe('Readiness is high, so a harder day fits.');
  });

  it('has the Dutch text too', () => {
    const nl: TFunction = (key, params) => translate('nl', key, params);
    expect(morningPlan(nl, 'nl', days, index, ill, null)[0]?.reason).toMatch(/^Je noteerde op di 24 nov dat je je ziek voelde, dus vandaag is dag 1 van 3 rustige dagen\./);
  });
});

describe('feeling first in the weekly plan', () => {
  const plan: WeeklyPlan = { ...defaultPlan(null), goals: ['loadDays'] };
  const week: PlanWeek = {
    start: '2026-11-23',
    end: '2026-11-29',
    isoWeek: 48,
    elapsed: 3,
    remaining: 4,
    goals: [{ goal: 'loadDays', done: 1, target: 3, left: 2, state: 'onTrack', dots: ['hit', 'miss', 'open', 'none', 'none', 'none', 'none'], measured: 2 }],
    onTrack: 1,
    met: 0,
  };
  const fixture = createFixtureDays(FIXTURE_NOW);
  const base = fixture[fixture.length - 1];
  if (base === undefined) throw new Error('fixture has no days');
  const today = { ...base, day: '2026-11-25', readiness: { ...base.readiness, value: 80 }, readinessCalibrating: false };

  it('drops the load-day nudge and says to keep it light', () => {
    const keys = (journal: Journal): string[] => planAdvice(plan, week, today, logs(journal)).map((line) => line.key);
    expect(keys({})).toContain('plan.left.todayHigh');
    const easy = planAdvice(plan, week, today, logs({ '2026-11-25': { injury: true } }));
    expect(easy.map((line) => line.key)).not.toContain('plan.left.todayHigh');
    expect(easy).toContainEqual({ key: 'plan.left.todayFeeling', labels: { question: 'journal.b.injury' } });
  });
});

describe('feeling first for the coach', () => {
  const ill = { '2026-03-09': { fever: true } };

  it('always tells the coach to put how the wearer feels first', () => {
    expect(buildSystemPrompt({ days: [], today: '2026-03-10', language: 'en', memory: null })).toContain('How the wearer feels comes before the numbers.');
  });

  it('names a recent illness only when the journal is shared', () => {
    const shared = buildSystemPrompt({ days: [], today: '2026-03-10', language: 'en', memory: null, journal: ill, access: { scores: true, sensors: false, journal: true, event: false } });
    expect(shared).toContain('Feeling first: the wearer logged fever on 2026-03-09. Until 2026-03-12, advise no hard training');
    const hidden = buildSystemPrompt({ days: [], today: '2026-03-10', language: 'en', memory: null, journal: ill, access: { scores: true, sensors: false, journal: false, event: false } });
    expect(hidden).not.toContain('Feeling first:');
    expect(buildFeelingSummary(logs(ill), '2026-03-13')).toBeNull();
    expect(buildFeelingSummary(logs(ill, '2026-03-10'), '2026-03-10')).toBeNull();
  });
});
