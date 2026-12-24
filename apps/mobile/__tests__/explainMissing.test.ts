import { SET_ASIDE_HEART_RATE_REASON, SET_ASIDE_SLEEP_REASON } from '@openhoop/analytics';
import type { SetAsideItem } from '@openhoop/core';

import { explainMissing, setAsideText, type MissingInput } from '@/data/explainMissing';
import { createFixtureDays } from '@/data/fixtureSource';
import { buildingProgress, firstWeekItems, readinessNightsLeft, remaining } from '@/data/progress';
import type { TermId } from '@/data/terms';
import { translate } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { missingStatus, whyText } from '@/ui/explain/whyText';

import { FIXTURE_NOW } from './support/appData';
import { FIRST_NIGHT_NOW_S, FIRST_NIGHT_SYNC_S, firstNightDay } from './support/firstNight';

const input = (term: TermId, reason: string | null, over: Partial<MissingInput> = {}): MissingInput => ({
  term,
  reason,
  days: [firstNightDay()],
  index: 0,
  nowS: FIRST_NIGHT_NOW_S,
  lastSyncAt: FIRST_NIGHT_SYNC_S,
  profileGaps: [],
  ...over,
});
const tEn: TFunction = (k, p) => translate('en', k, p);
const tNl: TFunction = (k, p) => translate('nl', k, p);

it('lists what is still building on the first night', () => {
  expect(firstWeekItems([firstNightDay()], 0).map((i) => [i.term, remaining(i.progress)])).toEqual([
    ['readiness', 7],
    ['consistency', 1],
    ['normalRange', 4],
    ['skinTempChange', 3],
    ['stress', 3],
  ]);
  expect(readinessNightsLeft([firstNightDay()], 0)).toBe(7);
  const fixture = createFixtureDays(FIXTURE_NOW);
  expect(firstWeekItems(fixture, fixture.length - 1)).toEqual([]);
});

it.each([
  ['consistency', { have: 1, need: 2, unit: 'nights' }, '2026-11-28'],
  ['readiness', { have: 1, need: 8, unit: 'nights' }, '2026-12-04'],
  ['skinTempChange', { have: 1, need: 4, unit: 'nights' }, '2026-11-30'],
  ['normalRange', { have: 1, need: 5, unit: 'nights' }, '2026-12-01'],
  ['stress', { have: 0, need: 3, unit: 'days' }, '2026-11-30'],
] as const)('explains %s as needing more nights', (term, progress, day) => {
  expect(explainMissing(input(term, term === 'stress' ? 'low-coverage' : 'needs-history'))).toMatchObject({
    kind: 'needs-nights',
    current: true,
    band: { state: 'read' },
    progress,
    expectedDay: day,
  });
});

it('counts only the nights of the last week for consistency, as the score does', () => {
  const back = firstNightDay();
  const earlier = (day: string) => firstNightDay({ day });
  expect(buildingProgress('consistency', [earlier('2026-11-01'), earlier('2026-11-02'), back], 2)).toEqual({ have: 1, need: 2, unit: 'nights' });
  expect(buildingProgress('consistency', [earlier('2026-11-02'), earlier('2026-11-25'), back], 2)).toEqual({ have: 2, need: 2, unit: 'nights' });
});

it('explains a finished day under ten hours', () => {
  const days = [firstNightDay({ day: '2026-11-26' }), firstNightDay()];
  expect(explainMissing(input('load', 'low-coverage', { days, index: 0 }))).toMatchObject({
    kind: 'day-running',
    wornMinutes: 482,
    current: false,
    expectedDay: null,
  });
});

it('maps the other reasons', () => {
  const noNight = firstNightDay({ sleep: { ...firstNightDay().sleep, periods: [] } });
  expect(explainMissing(input('hrv', 'no-sleep', { days: [noNight] }))).toMatchObject({
    kind: 'not-recorded',
    window: 'night',
    band: { state: 'no-window' },
  });
  expect(explainMissing(input('respiratoryRate', 'low-coverage'))).toMatchObject({ kind: 'thin-signal', progress: null });
  expect(explainMissing(input('calories', 'no-profile', { profileGaps: ['weight', 'birthYear'] }))).toMatchObject({
    kind: 'needs-profile',
    profileGaps: ['weight', 'birthYear'],
  });
  expect(explainMissing(input('load', 'missing-signal')).kind).toBe('signal-missing');
  expect(explainMissing(input('hrv', 'something-new')).kind).toBe('other');
});

it('never shows a check mark for a stale or missing sync', () => {
  expect(explainMissing(input('consistency', 'needs-history', { lastSyncAt: FIRST_NIGHT_NOW_S - 26 * 3600 })).band.state).toBe('stale');
  expect(explainMissing(input('consistency', 'needs-history', { lastSyncAt: null })).band.state).toBe('stale');
});

it('gives a past day no expected moment', () => {
  const days = [firstNightDay({ day: '2026-11-26' }), firstNightDay()];
  const expl = explainMissing(input('consistency', 'needs-history', { days, index: 0 }));
  expect(expl.expectedDay).toBeNull();
  expect(missingStatus(tEn, 'en', expl, 'row')).toBe('No number yet');
});

it('keeps at least one night left while readiness is hidden', () => {
  const usable = Array.from({ length: 8 }, (_, i) => firstNightDay({ day: `2026-11-${20 + i}` }));
  expect(readinessNightsLeft(usable, 7)).toBe(1);
});

it('counts to the three nights of an earlier calculation when it is the chosen one', () => {
  const chosen = firstNightDay({ readiness: { value: null, reason: 'no-sleep', coverage: null, algo: 'readiness.rec-rhr@2' } });
  expect(buildingProgress('readiness', [chosen], 0)).toEqual({ have: 1, need: 4, unit: 'nights' });
});

it('writes the consistency sheet', () => {
  const w = whyText(tEn, 'en', explainMissing(input('consistency', 'needs-history')));
  expect(w.subtitle).toBe('No number yet');
  expect(w.rows.map((r) => r.title)).toEqual(['Your band is being read', 'It needs more nights', 'Expected Saturday morning']);
  expect(w.rows.map((r) => r.body)).toEqual([
    'Synced 10:21. The night was recorded.',
    'It compares your bed and wake times over 2 nights. You have 1.',
    'If you wear the band tonight.',
  ]);
  expect(w.footer).toBe('Going to bed and getting up at similar times helps you sleep better, even when the hours stay the same.');
  expect(w.aboutLink).toBe('About Consistency ›');
});

it('writes counts, weekdays and Dutch correctly', () => {
  const skin = explainMissing(input('skinTempChange', 'needs-history'));
  expect(whyText(tEn, 'en', skin).rows[2]).toMatchObject({ title: 'Expected Monday morning', body: 'If you wear the band the next 3 nights.' });
  expect(whyText(tNl, 'nl', skin).rows[2]?.title).toBe('Verwacht maandagochtend');
  expect(missingStatus(tEn, 'en', skin, 'sheet')).toBe('No number until Monday');
  const consistency = explainMissing(input('consistency', 'needs-history'));
  expect(missingStatus(tEn, 'en', consistency, 'row')).toBe('1 more night');
  expect(missingStatus(tNl, 'nl', consistency, 'row')).toBe('Nog 1 nacht');
  expect(missingStatus(tEn, 'en', explainMissing(input('stress', 'low-coverage')), 'row')).toBe('3 more calm days');
});

it('writes the finished-day, not-recorded and stale sheets', () => {
  const days = [firstNightDay({ day: '2026-11-26' }), firstNightDay()];
  const load = explainMissing(input('load', 'low-coverage', { days, index: 0 }));
  expect(missingStatus(tEn, 'en', load, 'row')).toBe('Worn 8 h 2 min of 10 h');
  expect(whyText(tEn, 'en', load).rows[1]).toMatchObject({ body: 'Load needs 10 hours of heart rate in a day. This day had 8 h 2 min.' });
  expect(whyText(tEn, 'en', load).rows[1]?.bar).toBeCloseTo(482 / 600, 3);
  const noNight = firstNightDay({ sleep: { ...firstNightDay().sleep, periods: [] } });
  const nr = whyText(tEn, 'en', explainMissing(input('hrv', 'no-sleep', { days: [noNight] })));
  expect(nr.rows.map((r) => r.title)).toEqual(['No band data for the night', 'Nothing to work it out from', 'Next chance: tonight']);
  expect(nr.footer).toBe('OpenHoop never fills a gap with a guess. A night without data stays empty in your trends.');
  const stale = whyText(tEn, 'en', explainMissing(input('consistency', 'needs-history', { lastSyncAt: FIRST_NIGHT_NOW_S - 26 * 3600 })));
  expect(stale.rows[0]).toMatchObject({ title: 'Last sync 1 d ago', body: 'Sync the band to bring in your latest nights.' });
  const unknown = [firstNightDay({ day: '2026-11-26', loadValidMinutes: undefined }), firstNightDay()];
  expect(missingStatus(tEn, 'en', explainMissing(input('load', 'low-coverage', { days: unknown, index: 0 })), 'row')).toBe('Not enough readings');
});

it('stops counting normal range once any vital has enough nights, even with an intermittent vital', () => {
  const noSpo2 = { spo2: { ...firstNightDay().spo2, value: null, reason: 'missing-signal' } };
  const days = [0, 1, 2, 3, 4, 5].map((i) => firstNightDay({ day: `2026-11-${String(22 + i).padStart(2, '0')}`, ...(i === 1 || i === 2 ? noSpo2 : {}) }));
  for (const index of [4, 5]) {
    expect(buildingProgress('normalRange', days, index)).toBeNull();
    expect(firstWeekItems(days, index).some((i) => i.term === 'normalRange')).toBe(false);
  }
  for (let index = 0; index < days.length; index++) {
    const progress = buildingProgress('normalRange', days, index);
    if (progress !== null) expect(progress.have).toBeLessThanOrEqual(progress.need);
  }
});

it.each([
  ['en', tEn, ['weight'], 'Calories need your weight.'],
  ['en', tEn, ['weight', 'birthYear'], 'Calories need your weight and birth year.'],
  ['en', tEn, ['weight', 'height', 'birthYear'], 'Calories need your weight, height and birth year.'],
  ['nl', tNl, ['weight', 'birthYear'], 'Vul je gewicht en geboortejaar in voor calorieën.'],
  ['nl', tNl, ['weight', 'height', 'birthYear'], 'Vul je gewicht, lengte en geboortejaar in voor calorieën.'],
] as const)('joins missing profile fields naturally (%s %j)', (language, t, gaps, expected) => {
  const text = whyText(t, language, explainMissing(input('calories', 'no-profile', { profileGaps: [...gaps] })));
  expect(text.rows.some((r) => r.body === expected)).toBe(true);
});

it('keeps the expected weekday after midnight while the next night has not happened yet', () => {
  const afterMidnight = Date.UTC(2026, 10, 27, 23, 14) / 1000;
  const day = firstNightDay({ end: Date.UTC(2026, 10, 27, 18, 36) / 1000 });
  const expl = explainMissing(input('readiness', 'needs-history', { days: [day], nowS: afterMidnight, lastSyncAt: day.end }));
  expect(expl.expectedDay).toBe('2026-12-04');
  expect(whyText(tEn, 'en', expl).rows[2]?.title).toBe('Expected Friday morning');
});

it('counts from today once the band has sent nothing for over a day', () => {
  const later = Date.UTC(2026, 10, 30, 8, 0) / 1000;
  const day = firstNightDay({ end: Date.UTC(2026, 10, 27, 18, 36) / 1000 });
  expect(explainMissing(input('readiness', 'needs-history', { days: [day], nowS: later, lastSyncAt: day.end })).expectedDay).toBe('2026-12-07');
});

it('fills term parameters into the why-sheet footer, so valid minutes never show a raw {min}', () => {
  const w = whyText(tNl, 'nl', explainMissing(input('validMinutes', 'needs-history')));
  expect(w.footer).toContain('600');
  expect(w.footer).not.toContain('{min}');
});

describe('values set aside because they cannot be right', () => {
  const day = firstNightDay();
  const sleep: SetAsideItem = { kind: 'sleep', day: day.day, start: 1_000_000, end: 1_000_000 + 21 * 3_600, reason: 'too-long' };
  const resting: SetAsideItem = { kind: 'heart-rate', day: day.day, field: 'resting', value: 240, reason: 'heart-rate-out-of-range' };
  const otherDay: SetAsideItem = { ...sleep, day: '2026-11-20' };

  it('gives the set-aside sleep period of that day as the reason', () => {
    const expl = explainMissing(input('hrv', SET_ASIDE_SLEEP_REASON, { setAside: [sleep, resting, otherDay] }));
    expect(expl).toMatchObject({ kind: 'other', reason: SET_ASIDE_SLEEP_REASON, setAside: [sleep] });
    expect(missingStatus(tEn, 'en', expl, 'row')).toBe('Set aside: sleep over 20 hours');
    expect(missingStatus(tNl, 'nl', expl, 'row')).toBe('Apart gezet: slaap langer dan 20 uur');
  });

  it('gives the set-aside heart rate as the reason', () => {
    const expl = explainMissing(input('restingHr', SET_ASIDE_HEART_RATE_REASON, { setAside: [sleep, resting] }));
    expect(expl.setAside).toEqual([resting]);
    expect(missingStatus(tEn, 'en', expl, 'row')).toBe('Set aside: heart rate out of range');
  });

  it('lists nothing for other reasons', () => {
    expect(explainMissing(input('hrv', 'low-coverage', { setAside: [sleep] })).setAside).toEqual([]);
  });

  it('words each item in both languages', () => {
    const say = (t: TFunction, item: SetAsideItem): string => {
      const text = setAsideText(item);
      return `${t(text.what)}: ${t(text.why, text.params)}`;
    };
    expect(say(tEn, sleep)).toBe('Sleep period: Longer than any night of sleep.');
    expect(say(tNl, sleep)).toMatch(/^Slaapperiode: /);
    expect(say(tEn, { kind: 'workout', day: day.day, start: 1, end: 1, reason: 'end-not-after-start' })).toBe('Workout: Its end is not after its start.');
    expect(say(tEn, { kind: 'activity', id: 3, day: null, start: 1, end: 1 + 25 * 3_600, reason: 'too-long' })).toBe('Activity: Longer than a day. The band most likely missed the end.');
    expect(say(tEn, resting)).toBe('Resting heart rate: A heart cannot beat that fast. Most likely the band slipped.');
    expect(say(tEn, { ...resting, value: 3 })).toBe('Resting heart rate: A heart cannot beat that slowly. Most likely the band slipped.');
  });

  it('puts each set-aside value in the why sheet with its reason', () => {
    const rows = whyText(tEn, 'en', explainMissing(input('restingHr', SET_ASIDE_HEART_RATE_REASON, { setAside: [resting] }))).rows;
    expect(rows.filter((row) => row.id === 'aside')).toMatchObject([{ title: 'Resting heart rate: 240 bpm', body: 'A heart cannot beat that fast. Most likely the band slipped.' }]);
    expect(rows.some((row) => row.id === 'cause')).toBe(false);
  });
});
