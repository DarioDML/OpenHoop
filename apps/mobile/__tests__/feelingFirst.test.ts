import { buildFeelingSummary, buildSystemPrompt } from '@/coach/context';
import { addDays } from '@/data/derived';
import { feelingFirst, FEELING_FIRST_DAYS } from '@/data/feelingFirst';
import { createFixtureDays } from '@/data/fixtureSource';
import { aimAt } from '@/data/loadDerived';
import type { Journal } from '@/data/journalTrends';
import { loadAimRange } from '@/data/readinessDerived';
import { defaultPlan, planAdvice, type PlanWeek, type WeeklyPlan } from '@/data/weeklyPlan';
import { translate } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { briefSummary, morningPlan } from '@/ui/daily/briefText';

import { FIXTURE_NOW } from './support/appData';

describe('feelingFirst', () => {
  it('is null without a matching yes', () => {
    expect(feelingFirst({}, '2026-03-10')).toBeNull();
    expect(feelingFirst({ '2026-03-10': { 'feeling-ill': false, alcohol: true } }, '2026-03-10')).toBeNull();
  });

  it('finds a yes today, yesterday and two days ago', () => {
    expect(feelingFirst({ '2026-03-10': { fever: true } }, '2026-03-10')).toEqual({ questionId: 'fever', labelKey: 'journal.b.fever', day: '2026-03-10', daysAgo: 0 });
    expect(feelingFirst({ '2026-03-09': { injury: true } }, '2026-03-10')?.daysAgo).toBe(1);
    expect(feelingFirst({ '2026-03-08': { 'cold-flu': true } }, '2026-03-10')?.daysAgo).toBe(2);
  });

  it('ends after three days', () => {
    expect(FEELING_FIRST_DAYS).toBe(3);
    expect(feelingFirst({ '2026-03-07': { 'feeling-ill': true } }, '2026-03-10')).toBeNull();
  });

  it('ignores logs after the day', () => {
    expect(feelingFirst({ '2026-03-11': { 'feeling-ill': true } }, '2026-03-10')).toBeNull();
  });

  it('takes the most recent day first, then illness before injury', () => {
    const journal = { '2026-03-08': { fever: true }, '2026-03-09': { injury: true, 'feeling-ill': true } };
    expect(feelingFirst(journal, '2026-03-10')).toMatchObject({ questionId: 'feeling-ill', day: '2026-03-09' });
  });

  it('counts a positive count as yes', () => {
    expect(feelingFirst({ '2026-03-10': { injury: 1 } }, '2026-03-10')?.questionId).toBe('injury');
    expect(feelingFirst({ '2026-03-10': { injury: 0 } }, '2026-03-10')).toBeNull();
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
  const ill = { [addDays(today, -1)]: { 'feeling-ill': true } };

  it('keeps the lower half of the load band whatever readiness says', () => {
    const band = { mean: 10, low: 6, high: 14, count: 10 };
    expect(loadAimRange(band, 80, true)).toEqual({ low: 6, high: 10 });
    expect(loadAimRange(band, null, true)).toEqual({ low: 6, high: 10 });
    expect(loadAimRange(band, 80)).toEqual({ low: 10, high: 14 });
    const easy = aimAt(days, index, ill);
    const usual = aimAt(days, index, {});
    if (easy === null || usual === null) throw new Error('fixture has no load band');
    expect(easy.high).toBeLessThanOrEqual(usual.low);
  });

  it('leads the morning plan with how you feel', () => {
    const plan = morningPlan(t, 'en', days, index, ill, null);
    expect(plan[0]?.id).toBe('feeling');
    expect(plan[0]?.title).toBe('Take it easy today');
    expect(plan[0]?.reason).toContain('You logged “Feeling ill” yesterday.');
    expect(plan[0]?.reason).toContain('80');
    expect(plan[0]?.href).toEqual({ pathname: '/journal/log', params: { day: addDays(today, -1) } });
    expect(morningPlan(t, 'en', days, index, {}, null)[0]?.title).toBe('Go for a harder day');
  });

  it('says so in the short summary', () => {
    expect(briefSummary(t, 'en', days, index, ill)[0]).toBe('You logged “Feeling ill” recently, so keep today easy whatever your readiness says.');
    expect(briefSummary(t, 'en', days, index, {})[0]).toBe('Readiness is high, so a harder day fits.');
  });

  it('has the Dutch text too', () => {
    const nl: TFunction = (key, params) => translate('nl', key, params);
    expect(morningPlan(nl, 'nl', days, index, ill, null)[0]?.reason).toContain('Je noteerde “Ziek gevoeld” gisteren.');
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
    const keys = (journal: Journal): string[] => planAdvice(plan, week, today, journal).map((line) => line.key);
    expect(keys({})).toContain('plan.left.todayHigh');
    const easy = planAdvice(plan, week, today, { '2026-11-25': { injury: true } });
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
    const shared = buildSystemPrompt({ days: [], today: '2026-03-10', language: 'en', memory: null, journal: ill, access: { scores: true, sensors: false, journal: true } });
    expect(shared).toContain('Feeling first: the wearer logged fever on 2026-03-09. Until 2026-03-11, advise no hard training');
    const hidden = buildSystemPrompt({ days: [], today: '2026-03-10', language: 'en', memory: null, journal: ill, access: { scores: true, sensors: false, journal: false } });
    expect(hidden).not.toContain('Feeling first:');
    expect(buildFeelingSummary(ill, '2026-03-12')).toBeNull();
  });
});
