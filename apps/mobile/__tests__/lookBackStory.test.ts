import { addDays } from '@/data/derived';
import { buildYearStory, storyFacts, storyYears } from '@/data/lookBack/buildYearStory';
import { yearPeriod } from '@/data/lookBack/periods';
import { nightsSlide, sessionsSlide, weeksSlide } from '@/data/lookBack/shortSlides';
import { bedtimeSlide, compareSlide, hrvSlide, loadSlide, otherWaySlide, sleepSlide, strengthSlide, trainingSlide } from '@/data/lookBack/slides';
import { mergeStoryDays } from '@/data/lookBack/storyDays';

import { FULL_GAPS, type BandValues, type ImportedValues, activityRow, importedSleep, bandDays, daysBetween, importedDays, importedWorkout, inputOf, localEpoch, sourcesOf, strengthSession, strengthSet } from './support/lookBackData';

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
    expect(story?.slides[0]).toMatchObject({ kind: 'shortOpening', spanDays: 26, since: '2026-12-06', until: '2026-12-31', measured: 25 });
  });

  it('fills the dials from the first measured day on', () => {
    const input = inputOf({ days: bandDays('2026-12-06', '2026-12-31', { gaps: ['2026-12-18'] }) });
    const story = buildYearStory(input, 2026, '2026-12-31');
    expect(story?.dials).toHaveLength(12);
    expect(story?.dials[11]).toMatchObject({ month: 12, days: 31, counted: 26, measured: 25, gaps: [18] });
    expect(story?.dials[0]).toMatchObject({ counted: 0, measured: 0, gaps: [] });
  });

  it('says on which day of the month the counted block starts', () => {
    const story = buildYearStory(inputOf({ days: bandDays('2026-12-06', '2026-12-20') }), 2026, '2026-12-20');
    expect(story?.dials[11]).toMatchObject({ from: 6, counted: 15, measured: 15 });
    expect(story?.dials[0]).toMatchObject({ from: 1, counted: 0 });
    expect(story?.dials[10]).toMatchObject({ from: 1, counted: 0 });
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

  it('lists the years with a story, newest first, up to today', () => {
    const input = inputOf({ days: bandDays('2025-12-01', '2026-03-05') });
    expect(storyYears(input, '2026-12-31')).toEqual([2026, 2025]);
    expect(storyYears(input, '2026-01-05')).toEqual([2025]);
    expect(storyYears(input, '2025-12-25')).toEqual([2025]);
  });

  it('lists only years with enough measured days for a story', () => {
    const thin = inputOf({ days: [...bandDays('2025-06-01', '2025-06-13'), ...bandDays('2026-06-01', '2026-06-14')] });
    expect(storyYears(thin, '2026-12-31')).toEqual([2026]);
    const enough = inputOf({ days: [...bandDays('2025-06-01', '2025-06-14'), ...bandDays('2026-06-01', '2026-06-14')] });
    expect(storyYears(enough, '2026-12-31')).toEqual([2026, 2025]);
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
    expect(story?.slides.map((s) => s.kind)).toEqual(['opening', 'sleep', 'bedtime', 'load', 'hrv', 'run', 'close']);
  });
});

describe('training and strength slides', () => {
  const at = (day: string, startMin: number, minutes: number, type: string, id: number) => activityRow(id, localEpoch(day, startMin), localEpoch(day, startMin + minutes), { type });

  it('totals training time with each session once and flags imported sessions', () => {
    const vendor = {
      ...importedDays('2026-02-20', '2026-02-25'),
      workouts: [importedWorkout(localEpoch('2026-02-21', 9 * 60), 30, 'Running'), importedWorkout(localEpoch('2026-02-22', 9 * 60), 30, 'Running')],
    };
    const activities = [
      at('2026-03-02', 600, 60, 'running', 1),
      at('2026-03-03', 600, 60, 'running', 2),
      at('2026-03-04', 600, 30, 'walking', 3),
      at('2026-03-05', 600, 45, 'cycling', 4),
      at('2026-03-06', 600, 20, 'yoga', 5),
    ];
    const input = inputOf({ days: bandDays('2026-03-01', '2026-03-10'), activities, vendor });
    const slide = trainingSlide(input.sessions, input.days, 2026);
    if (slide?.kind !== 'training') throw new Error('no training slide');
    expect(slide.sessions).toBe(7);
    expect(slide.totalS).toBe(16_500);
    expect(slide.imported).toBe(true);
    expect(slide.source).toBe('both');
    expect(slide.kinds).toEqual([
      { kind: 'running', seconds: 10_800 },
      { kind: 'cycling', seconds: 2_700 },
      { kind: 'walking', seconds: 1_800 },
      { kind: 'other', seconds: 1_200 },
    ]);
    expect(slide.kinds.reduce((sum, k) => sum + k.seconds, 0)).toBe(slide.totalS);
    const bandOnly = inputOf({ days: bandDays('2026-03-01', '2026-03-10'), activities: activities.slice(0, 1) });
    expect(trainingSlide(bandOnly.sessions, bandOnly.days, 2026)).toMatchObject({ imported: false, source: 'band', kinds: [{ kind: 'running', seconds: 3_600 }] });
    expect(trainingSlide([], bandOnly.days, 2026)).toBeNull();
  });

  const sessionsOf = (count: number, tweak?: (index: number) => ReturnType<typeof strengthSet>[] | undefined) =>
    Array.from({ length: count }, (_, index) => {
      const day = `2026-${String(index + 1).padStart(2, '0')}-${index === 9 ? '09' : '05'}`;
      const sets = tweak?.(index) ?? [
        strengthSet('Squat', 'quads', 100, 5),
        strengthSet('Squat', 'quads', 100, 5),
        strengthSet('Bench', 'chest', 60, 8),
        strengthSet('Warm-up', 'chest', 200, 1, { phase: 'warmup' }),
      ];
      return strengthSession(index + 1, day, 18 * 60, 45, sets);
    });

  it('needs 10 logged strength sessions', () => {
    expect(strengthSlide(sessionsOf(9), 2026)).toBeNull();
    expect(strengthSlide(sessionsOf(10), 2026)).not.toBeNull();
    const unfinished = sessionsOf(10).map((s, index) => (index === 0 ? { ...s, endedAt: null } : s));
    expect(strengthSlide(unfinished, 2026)).toBeNull();
    expect(strengthSlide(sessionsOf(10), 2025)).toBeNull();
  });

  it('names the heaviest set and the busiest muscle', () => {
    const heavy = (index: number) =>
      index === 9
        ? [strengthSet('Squat', 'quads', 110, 5), strengthSet('Squat', 'quads', 100, 5), strengthSet('Bench', 'chest', 60, 8), strengthSet('Warm-up', 'chest', 200, 1, { phase: 'warmup' })]
        : undefined;
    const slide = strengthSlide(sessionsOf(10, heavy), 2026);
    if (slide?.kind !== 'strength') throw new Error('no strength slide');
    expect(slide.heaviest).toEqual({ exerciseName: 'Squat', weightKg: 110, reps: 5, day: '2026-10-09' });
    expect(slide.topMuscle).toBe('quads');
    expect(slide.sets).toBe(30);
    expect(slide.months).toEqual([3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 0, 0]);
  });

  it('breaks a muscle tie toward the earlier group and a weight tie toward more reps, then the earlier set', () => {
    const tied = (index: number) => [strengthSet('Bench', 'chest', 80, index === 5 ? 6 : 5), strengthSet('Squat', 'quads', 80, 5)];
    const slide = strengthSlide(sessionsOf(10, tied), 2026);
    if (slide?.kind !== 'strength') throw new Error('no strength slide');
    expect(slide.topMuscle).toBe('chest');
    expect(slide.heaviest).toEqual({ exerciseName: 'Bench', weightKg: 80, reps: 6, day: '2026-06-05' });
    const same = strengthSlide(sessionsOf(10, () => [strengthSet('Bench', 'chest', 80, 5)]), 2026);
    if (same?.kind !== 'strength') throw new Error('no strength slide');
    expect(same.heaviest.day).toBe('2026-01-05');
  });

  it('puts training and strength into the full story', () => {
    const input = inputOf({
      days: bandDays('2026-01-01', '2026-12-31', { gaps: FULL_GAPS }),
      activities: [at('2026-03-02', 600, 60, 'running', 1)],
      strength: sessionsOf(10),
    });
    const story = buildYearStory(input, 2026, '2027-01-02');
    expect(story?.slides.map((s) => s.kind)).toEqual(['opening', 'sleep', 'bedtime', 'training', 'strength', 'load', 'hrv', 'run', 'close']);
  });
});

describe('biggest Load week', () => {
  it('picks the week with the highest mean Load among weeks of 5 measured days', () => {
    const band = bandDays('2026-09-07', '2026-09-27', {
      gaps: ['2026-09-19', '2026-09-20', '2026-09-25', '2026-09-26', '2026-09-27'],
      values: (day) => (day >= '2026-09-14' && day <= '2026-09-18' ? { load: 17 } : day >= '2026-09-21' ? { load: 20 } : {}),
    });
    const vendor = importedDays('2026-08-03', '2026-08-14', { values: () => ({ dayStrain: 20 }) });
    const days = mergeStoryDays(sourcesOf({ days: band, vendor }));
    const slide = loadSlide(days);
    if (slide?.kind !== 'load') throw new Error('no load slide');
    expect(slide.weekStart).toBe('2026-09-14');
    expect(slide.weekMean).toBe(17);
    expect(slide.yearMean).toBeCloseTo(14.25, 6);
    expect(slide.weeks).toEqual([
      { start: '2026-09-07', mean: 9 },
      { start: '2026-09-14', mean: 17 },
    ]);
  });

  it('does not let imported days make up the five a week needs', () => {
    const band = [...bandDays('2026-03-06', '2026-03-06', { values: () => ({ load: 20 }) }), ...bandDays('2026-03-09', '2026-03-22')];
    const days = mergeStoryDays(sourcesOf({ days: band, vendor: importedDays('2026-03-02', '2026-03-05') }));
    const slide = loadSlide(days);
    if (slide?.kind !== 'load') throw new Error('no load slide');
    expect(slide.weeks.map((w) => w.start)).toEqual(['2026-03-09', '2026-03-16']);
    expect(slide.weekMean).toBe(9);
  });

  it('counts only band days that have a Load value towards the five', () => {
    const band = bandDays('2026-03-02', '2026-03-06', { values: (day) => (day < '2026-03-05' ? { load: 18 } : { load: null }) });
    expect(loadSlide(mergeStoryDays(sourcesOf({ days: band })))).toBeNull();
  });

  it('leaves the slide out when no week has band Load', () => {
    expect(loadSlide(mergeStoryDays(sourcesOf({ vendor: importedDays('2026-08-03', '2026-08-14', { values: () => ({ dayStrain: 20 }) }) })))).toBeNull();
  });
});

describe('first month against last', () => {
  const swing = (day: string): number => (day.endsWith('-31') ? 0 : Number(day.slice(8, 10)) % 2 === 0 ? 1 : -1);
  const monthly =
    (first: Partial<BandValues>, last: Partial<BandValues>, wobble: (sign: number) => Partial<BandValues> = () => ({})) =>
    (day: string): Partial<BandValues> => {
      const month = day.slice(5, 7);
      if (month === '01') return { ...first, ...wobble(swing(day)) };
      if (month === '12') return { ...last, ...wobble(swing(day)) };
      return {};
    };
  const bandYear = (values: (day: string) => Partial<BandValues>) => mergeStoryDays(sourcesOf({ days: bandDays('2026-01-01', '2026-12-31', { values }) }));

  it('compares HRV between the first and last month of one source', () => {
    const slide = hrvSlide(bandYear(monthly({ hrv: 54 }, { hrv: 61 })));
    if (slide?.kind !== 'hrv') throw new Error('no hrv slide');
    expect(slide.first).toMatchObject({ month: 1, value: 54, count: 31, source: 'band' });
    expect(slide.last).toMatchObject({ month: 12, value: 61, count: 31, source: 'band' });
    expect(slide.months).toHaveLength(12);
    expect(slide.months[0]).toBe(54);
    expect(slide.months[5]).toBe(55);
  });

  it('shows HRV that went down just the same', () => {
    const slide = hrvSlide(bandYear(monthly({ hrv: 61 }, { hrv: 54 })));
    if (slide?.kind !== 'hrv') throw new Error('no hrv slide');
    expect(slide.last.value - slide.first.value).toBe(-7);
  });

  it('never compares an imported first month with a band last month', () => {
    const mixed = mergeStoryDays(sourcesOf({ vendor: importedDays('2026-01-01', '2026-01-31', { values: () => ({ hrv: 40 }) }), days: bandDays('2026-02-01', '2026-12-31') }));
    const slide = hrvSlide(mixed);
    if (slide?.kind !== 'hrv') throw new Error('no hrv slide');
    expect(slide.first).toMatchObject({ month: 2, source: 'band' });
    expect(slide.last).toMatchObject({ month: 12, source: 'band' });
    const split = mergeStoryDays(sourcesOf({ vendor: importedDays('2026-01-01', '2026-01-31'), days: bandDays('2026-12-01', '2026-12-31') }));
    expect(hrvSlide(split)).toBeNull();
  });

  it('needs 14 nights in each month', () => {
    const thin = mergeStoryDays(sourcesOf({ days: [...bandDays('2026-01-01', '2026-01-13'), ...bandDays('2026-12-01', '2026-12-31')] }));
    expect(hrvSlide(thin)).toBeNull();
  });

  it('lists a value that went the other way by more than its own spread', () => {
    const spread = bandYear((day) => {
      const sign = swing(day);
      const base = monthly({ restingHr: 55, asleepS: 25_800, steps: 9_000 }, { restingHr: 58, asleepS: 25_500, steps: 7_800 })(day);
      if (base.restingHr === undefined || base.restingHr === null) return {};
      return { restingHr: base.restingHr + sign, asleepS: (base.asleepS ?? 0) + sign * 1_200, steps: (base.steps ?? 0) + sign * 500 };
    });
    const slide = otherWaySlide(spread, []);
    if (slide?.kind !== 'otherWay') throw new Error('no other way slide');
    expect(slide.items.map((i) => i.value)).toEqual(['restingHr', 'steps']);
    expect(slide.items[0]).toMatchObject({ first: { month: 1, value: 55 }, last: { month: 12, value: 58 } });
    expect(slide.items[1]).toMatchObject({ first: { month: 1, value: 9_000 }, last: { month: 12, value: 7_800 } });
    expect(slide.months).toHaveLength(12);
    expect(slide.months[0]).toBe(55);
  });

  it('lists training that went down, in the fixed order after steps', () => {
    const days = bandYear(monthly({ steps: 9_000 }, { steps: 7_000 }));
    const sessions = days.flatMap((d) => {
      const month = d.day.slice(5, 7);
      const minutes = month === '01' ? 60 : month === '12' ? 30 : 0;
      if (minutes === 0) return [];
      const start = localEpoch(d.day, 600);
      return [{ key: `t:${d.day}`, day: d.day, start, end: start + minutes * 60, kind: 'running' as const, countedS: minutes * 60, source: 'training' as const, distanceM: null }];
    });
    const slide = otherWaySlide(days, sessions);
    if (slide?.kind !== 'otherWay') throw new Error('no other way slide');
    expect(slide.items.map((i) => i.value)).toEqual(['steps', 'training']);
    expect(slide.items[1]).toMatchObject({ first: { month: 1, value: 3_600 }, last: { month: 12, value: 1_800 } });
  });

  it('leaves the slide out when nothing went the other way', () => {
    expect(otherWaySlide(bandYear(monthly({ restingHr: 58, steps: 7_800 }, { restingHr: 55, steps: 9_000 })), [])).toBeNull();
    expect(otherWaySlide([], [])).toBeNull();
  });
});

describe('year against the year before', () => {
  const hourAt = (id: number, day: string) => activityRow(id, localEpoch(day, 600), localEpoch(day, 660), { type: 'running' });
  const hours = (first: string, count: number, firstId: number) => Array.from({ length: count }, (_, index) => hourAt(firstId + index, addDays(first, index * 3)));
  const yearValues = (sleep: number, resting: number) => (day: string) => (day.startsWith('2026-') ? { asleepS: sleep, restingHr: resting } : { asleepS: 25_800, restingHr: 56 });
  const compareOf = (input: ReturnType<typeof inputOf>) => compareSlide(input, 2026, '2026-12-31');

  it('compares training, sleep and resting heart rate with a band year before', () => {
    const input = inputOf({
      days: bandDays('2025-01-01', '2026-12-31', { values: yearValues(26_400, 54) }),
      activities: [...hours('2025-01-01', 10, 1), ...hours('2026-01-01', 20, 100)],
    });
    expect(compareOf(input)).toEqual({
      kind: 'compare',
      earlier: 2025,
      earlierSource: 'band',
      rows: [
        { value: 'trainingWeek', earlier: (36_000 / 365) * 7, current: (72_000 / 365) * 7 },
        { value: 'sleep', earlier: 25_800, current: 26_400 },
        { value: 'restingHr', earlier: 56, current: 54 },
      ],
      left: [],
    });
  });

  it('compares training per week so a part-year is not set against a full year', () => {
    const weekly = (first: string, count: number, firstId: number) => Array.from({ length: count }, (_, index) => hourAt(firstId + index, addDays(first, index * 7)));
    const input = inputOf({ days: bandDays('2025-09-01', '2026-12-31'), activities: [...weekly('2025-09-01', 17, 1), ...weekly('2026-01-05', 52, 100)] });
    const slide = compareOf(input);
    if (slide?.kind !== 'compare') throw new Error('no compare slide');
    const row = slide.rows.find((r) => r.value === 'trainingWeek');
    if (row === undefined) throw new Error('no training row');
    expect(Math.abs(row.earlier / row.current - 1)).toBeLessThan(0.05);
    expect(row.current).toBeCloseTo((52 * 3_600 * 7) / 365, 6);
  });

  it('compares with an imported year before and says where it comes from', () => {
    const workouts = Array.from({ length: 154 }, (_, index) => importedWorkout(localEpoch(addDays('2025-01-01', index * 2), 600), 60, 'Running'));
    const vendor = { ...importedDays('2025-01-01', '2025-12-31', { values: () => ({ asleepMin: 426, restingHr: 57 }) }), workouts };
    const input = inputOf({ days: bandDays('2026-01-01', '2026-12-31'), activities: hours('2026-01-01', 20, 100), vendor });
    const slide = compareOf(input);
    if (slide?.kind !== 'compare') throw new Error('no compare slide');
    expect(slide.earlier).toBe(2025);
    expect(slide.earlierSource).toBe('imported');
    expect(slide.rows).toEqual([
      { value: 'trainingWeek', earlier: (554_400 / 365) * 7, current: (72_000 / 365) * 7 },
      { value: 'sleep', earlier: 25_560, current: 25_800 },
      { value: 'restingHr', earlier: 57, current: 56 },
    ]);
  });

  it('says when the year before comes partly from imported history', () => {
    const input = inputOf({ days: [...bandDays('2025-06-11', '2025-12-31'), ...bandDays('2026-01-01', '2026-12-31')], vendor: importedDays('2025-01-01', '2025-06-10'), activities: hours('2026-01-01', 5, 100) });
    expect(compareOf(input)).toMatchObject({ kind: 'compare', earlier: 2025, earlierSource: 'both' });
  });

  it('leaves a row out when the year before has under 60 days of that value', () => {
    const noSleep = (lastBlank: string) => daysBetween('2025-09-01', lastBlank);
    const build = (lastBlank: string) =>
      inputOf({ days: bandDays('2025-09-01', '2026-12-31', { noSleep: noSleep(lastBlank) }), activities: [...hours('2025-09-05', 5, 1), ...hours('2026-01-01', 5, 100)] });
    const short = compareOf(build('2025-11-02'));
    if (short?.kind !== 'compare') throw new Error('no compare slide');
    expect(short.rows.map((r) => r.value)).toEqual(['trainingWeek', 'restingHr']);
    expect(short.left).toEqual(['sleep']);
    const enough = compareOf(build('2025-11-01'));
    if (enough?.kind !== 'compare') throw new Error('no compare slide');
    expect(enough.rows.map((r) => r.value)).toEqual(['trainingWeek', 'sleep', 'restingHr']);
    expect(enough.left).toEqual([]);
  });

  it('names strength sets and steps when the year before lacks them', () => {
    const strength = Array.from({ length: 10 }, (_, index) => strengthSession(index + 1, `2026-${String(index + 1).padStart(2, '0')}-05`, 1080, 45, [strengthSet('Squat', 'quads', 100, 5)]));
    const input = inputOf({ days: bandDays('2026-01-01', '2026-12-31'), vendor: importedDays('2025-01-01', '2025-12-31'), activities: hours('2026-01-01', 5, 100), strength });
    const slide = compareOf(input);
    if (slide?.kind !== 'compare') throw new Error('no compare slide');
    expect(slide.left).toEqual(['trainingWeek', 'strengthSets', 'steps']);
    expect(slide.rows.map((r) => r.value)).toEqual(['sleep', 'restingHr']);
  });

  it('is left out without an earlier year', () => {
    expect(compareOf(inputOf({ days: bandDays('2026-01-01', '2026-12-31'), activities: hours('2026-01-01', 5, 100) }))).toBeNull();
  });
});

describe('short story slides', () => {
  const FIRST = '2026-12-06';
  const LAST = '2026-12-31';
  const startValues = (day: string) => (day === '2026-12-19' ? { asleepS: 31_200 } : day === '2026-12-11' ? { asleepS: 18_900 } : {});
  const startDays = (extra: Parameters<typeof bandDays>[2] = {}) => bandDays(FIRST, LAST, { gaps: ['2026-12-18'], values: startValues, ...extra });

  it('lists the nights one by one with the missing one', () => {
    const slide = nightsSlide(mergeStoryDays(sourcesOf({ days: startDays() })), FIRST, LAST);
    if (slide?.kind !== 'nights') throw new Error('no nights slide');
    expect(slide.nights).toHaveLength(26);
    expect(slide.nights[0]).toEqual({ day: '2026-12-06', asleepS: 25_800 });
    expect(slide.nights[12]).toEqual({ day: '2026-12-18', asleepS: null });
    expect(slide.missing).toEqual(['2026-12-18']);
    expect(slide.longest).toEqual({ day: '2026-12-19', asleepS: 31_200 });
    expect(slide.shortest).toEqual({ day: '2026-12-11', asleepS: 18_900 });
    expect(slide.meanS).toBeCloseTo((25_800 * 23 + 31_200 + 18_900) / 25, 6);
  });

  it('counts a measured day without a night as missing and leaves the slide out with no night', () => {
    const slide = nightsSlide(mergeStoryDays(sourcesOf({ days: startDays({ noSleep: ['2026-12-07'] }) })), FIRST, LAST);
    if (slide?.kind !== 'nights') throw new Error('no nights slide');
    expect(slide.missing).toEqual(['2026-12-07', '2026-12-18']);
    expect(nightsSlide([], FIRST, LAST)).toBeNull();
  });

  it('compares the first and latest week of 5 measured days', () => {
    const days = mergeStoryDays(
      sourcesOf({
        days: startDays({
          values: (day) => (day >= '2026-12-21' ? { asleepS: 27_000, restingHr: 52, steps: 9_500 } : { asleepS: 25_800, restingHr: 56, steps: 8_000 }),
        }),
      }),
    );
    const slide = weeksSlide(days, FIRST, LAST);
    if (slide?.kind !== 'weeks') throw new Error('no weeks slide');
    expect(slide.first).toEqual({ start: '2026-12-07', index: 1, sleepS: 25_800, restingHr: 56, steps: 8_000 });
    expect(slide.latest).toEqual({ start: '2026-12-21', index: 3, sleepS: 27_000, restingHr: 52, steps: 9_500 });
  });

  it('needs 5 measured days in a week and two weeks to compare', () => {
    const days = mergeStoryDays(sourcesOf({ days: bandDays('2026-12-07', '2026-12-13') }));
    expect(weeksSlide(days, '2026-12-07', LAST)).toBeNull();
    const fourDays = mergeStoryDays(sourcesOf({ days: [...bandDays('2026-12-07', '2026-12-13'), ...bandDays('2026-12-14', '2026-12-17')] }));
    expect(weeksSlide(fourDays, '2026-12-07', LAST)).toBeNull();
  });

  it('takes both weeks from the band when both have it, else from the imported history', () => {
    const vendor = importedDays('2026-12-07', '2026-12-13', { values: () => ({ asleepMin: 400, restingHr: 60 }) });
    const mixed = mergeStoryDays(sourcesOf({ vendor, days: bandDays('2026-12-14', '2026-12-20', { values: () => ({ asleepS: 27_000, restingHr: 50, steps: 9_000 }) }) }));
    const slide = weeksSlide(mixed, '2026-12-07', LAST);
    if (slide?.kind !== 'weeks') throw new Error('no weeks slide');
    expect(slide.first).toMatchObject({ start: '2026-12-07', sleepS: null, restingHr: null, steps: null });
    expect(slide.latest).toMatchObject({ start: '2026-12-14', sleepS: null, restingHr: null, steps: 9_000 });
    const both = mergeStoryDays(sourcesOf({ vendor: importedDays('2026-12-07', '2026-12-20', { values: () => ({ asleepMin: 400, restingHr: 60 }) }) }));
    expect(weeksSlide(both, '2026-12-07', LAST)).toMatchObject({ first: { sleepS: 24_000, restingHr: 60 }, latest: { sleepS: 24_000, restingHr: 60 } });
  });

  it('counts sessions so far with strength sets', () => {
    const squats = Array.from({ length: 32 }, () => strengthSet('Squat', 'quads', 100, 5));
    const strength = ['2026-12-08', '2026-12-10', '2026-12-12'].map((day, index) => strengthSession(index + 1, day, 1080, 45, squats));
    const at = (day: string, id: number) => activityRow(id, localEpoch(day, 600), localEpoch(day, 660), { type: id < 14 ? 'running' : 'walking' });
    const activities = ['2026-12-07', '2026-12-09', '2026-12-11', '2026-12-13', '2026-12-14', '2026-12-15'].map((day, index) => at(day, index + 10));
    const input = inputOf({ days: startDays(), activities, strength });
    const slide = sessionsSlide(input.sessions, input.strength, 2026);
    if (slide?.kind !== 'sessions') throw new Error('no sessions slide');
    expect(slide.count).toBe(9);
    expect(slide.strengthSets).toBe(96);
    expect(slide.strengthSessions).toBe(3);
    expect(slide.imported).toBe(false);
    expect(slide.kinds.reduce((sum, k) => sum + k.seconds, 0)).toBe(input.sessions.reduce((sum, s) => sum + s.countedS, 0));
    expect(sessionsSlide([], [], 2026)).toBeNull();
  });

  it('flags imported workouts on the sessions slide', () => {
    const vendor = { ...importedDays('2026-01-15', '2026-02-28'), workouts: [importedWorkout(localEpoch('2026-02-02', 9 * 60), 40, 'Running'), importedWorkout(localEpoch('2026-02-04', 9 * 60), 40, 'Running')] };
    const input = inputOf({ vendor });
    const slide = sessionsSlide(input.sessions, input.strength, 2026);
    if (slide?.kind !== 'sessions') throw new Error('no sessions slide');
    expect(slide.count).toBe(2);
    expect(slide.imported).toBe(true);
    const story = buildYearStory(input, 2026, '2026-12-27');
    expect(story?.short).toBe(true);
    expect(story?.slides.find((s) => s.kind === 'sessions')).toMatchObject({ imported: true });
  });

  it('ends the short story at the last measured day', () => {
    const story = buildYearStory(inputOf({ days: bandDays('2026-01-05', '2026-02-20') }), 2026, '2026-12-27');
    expect(story?.short).toBe(true);
    expect(story?.slides[0]).toMatchObject({ kind: 'shortOpening', spanDays: 47, since: '2026-01-05', until: '2026-02-20' });
    const nights = story?.slides.find((s) => s.kind === 'nights');
    if (nights?.kind !== 'nights') throw new Error('no nights slide');
    expect(nights.nights).toHaveLength(47);
    expect(nights.nights[46]?.day).toBe('2026-02-20');
    expect(nights.missing).toEqual([]);
    expect(story?.lastDay).toBe('2026-12-27');
    expect(story?.dials[11]).toMatchObject({ counted: 27, measured: 0 });
  });

  it('tells the short story in its own order', () => {
    const story = buildYearStory(inputOf({ days: startDays(), activities: [activityRow(1, localEpoch('2026-12-08', 600), localEpoch('2026-12-08', 660))] }), 2026, LAST);
    expect(story?.short).toBe(true);
    expect(story?.slides.map((s) => s.kind)).toEqual(['shortOpening', 'nights', 'weeks', 'sessions', 'close']);
    expect(story?.slides[0]).toMatchObject({ kind: 'shortOpening', slides: 5 });
    expect(story?.slides[4]).toEqual({ kind: 'close', measured: 25, slides: 5, short: true });
  });
});

describe('whole stories and their facts', () => {
  const signOf = (day: string): number => (day.endsWith('-31') ? 0 : Number(day.slice(8, 10)) % 2 === 0 ? 1 : -1);
  const restingFor = (day: string): number => (day.startsWith('2026-01') ? 55 : day.startsWith('2026-12') ? 58 : 56) + signOf(day);
  const hourRuns = (first: string, count: number, firstId: number) =>
    Array.from({ length: count }, (_, index) => {
      const day = addDays(first, index * 3);
      return activityRow(firstId + index, localEpoch(day, 600), localEpoch(day, 660), { type: 'running' });
    });
  const squats = [strengthSet('Squat', 'quads', 100, 5), strengthSet('Squat', 'quads', 100, 5), strengthSet('Bench', 'chest', 60, 8)];
  const tenSessions = Array.from({ length: 10 }, (_, index) => strengthSession(index + 1, `2026-${String(index + 1).padStart(2, '0')}-05`, 1080, 45, squats));
  it('tells the full year in the designed order', () => {
    const band = bandDays('2025-10-01', '2026-12-31', {
      gaps: FULL_GAPS,
      values: (day) => ({
        hrv: day.startsWith('2026-12') ? 61 : day.startsWith('2026-01') ? 54 : 55,
        restingHr: restingFor(day),
        steps: day === '2026-09-01' ? 28_000 : 8_000,
      }),
    });
    const input = inputOf({ days: band, activities: [...hourRuns('2025-10-02', 10, 1), ...hourRuns('2026-01-02', 12, 100)], strength: tenSessions });
    const story = buildYearStory(input, 2026, '2027-01-02');
    expect(story?.slides.map((s) => s.kind)).toEqual(['opening', 'sleep', 'bedtime', 'training', 'strength', 'load', 'hrv', 'otherWay', 'run', 'records', 'compare', 'close']);
    expect(story?.facts).toEqual([
      { kind: 'trainingTime', seconds: 12 * 3_600 + 10 * 2_700 },
      { kind: 'strengthSets', sets: 30 },
      { kind: 'longestRun', days: 96, first: '2026-06-02', last: '2026-09-05' },
      { kind: 'sleepPerNight', seconds: 25_800 },
      { kind: 'hrvChange', deltaMs: 7 },
    ]);
  });

  it('mixes a part-imported year without crossing sources', () => {
    const input = inputOf({ vendor: importedDays('2026-01-01', '2026-03-31'), days: bandDays('2026-04-01', '2026-12-31', { values: (day) => (day.startsWith('2026-12') ? { hrv: 61 } : {}) }) });
    const story = buildYearStory(input, 2026, '2027-01-02');
    expect(story?.slides[0]).toMatchObject({ kind: 'opening', source: 'both' });
    const hrv = story?.slides.find((s) => s.kind === 'hrv');
    expect(hrv).toMatchObject({ first: { month: 4, source: 'band' }, last: { month: 12, source: 'band' } });
  });

  it('gives an imported-only year only the slides its values allow', () => {
    const values = (day: string): Partial<ImportedValues> => ({ restingHr: restingFor(day) });
    const story = buildYearStory(inputOf({ vendor: importedDays('2026-01-01', '2026-12-31', { values }) }), 2026, '2027-01-02');
    const kinds = story?.slides.map((s) => s.kind);
    expect(kinds).toEqual(['opening', 'sleep', 'bedtime', 'hrv', 'otherWay', 'run', 'close']);
    const other = story?.slides.find((s) => s.kind === 'otherWay');
    if (other?.kind !== 'otherWay') throw new Error('no other way slide');
    expect(other.items.map((i) => i.value)).toEqual(['restingHr']);
    expect(story?.source).toBe('imported');
    expect(story?.facts.map((f) => f.kind)).toEqual(['longestRun', 'sleepPerNight', 'hrvChange']);
  });

  it('lists facts in the fixed order and only from slides that exist', () => {
    const slides = [
      { kind: 'hrv', first: { month: 1, value: 61, count: 31, source: 'band' }, last: { month: 12, value: 54, count: 31, source: 'band' }, months: [] },
      { kind: 'run', days: 20, first: '2026-02-01', last: '2026-02-20', source: 'band' },
      { kind: 'sleep', totalS: 0, nights: 1, meanS: 26_000, months: [], longestMonth: 1 },
      { kind: 'strength', sets: 40, months: [], topMuscle: 'quads', heaviest: { exerciseName: 'Squat', weightKg: 100, reps: 5, day: '2026-01-05' } },
      { kind: 'training', totalS: 7_200, sessions: 2, kinds: [], imported: false, source: 'band' },
    ] as const;
    expect(storyFacts(slides)).toEqual([
      { kind: 'trainingTime', seconds: 7_200 },
      { kind: 'strengthSets', sets: 40 },
      { kind: 'longestRun', days: 20, first: '2026-02-01', last: '2026-02-20' },
      { kind: 'sleepPerNight', seconds: 26_000 },
      { kind: 'hrvChange', deltaMs: -7 },
    ]);
    expect(storyFacts([])).toEqual([]);
  });

  it('takes the facts of a short story from its nights and sessions', () => {
    const squatsOf = Array.from({ length: 32 }, () => strengthSet('Squat', 'quads', 100, 5));
    const strength = ['2026-12-08', '2026-12-10', '2026-12-12'].map((day, index) => strengthSession(index + 1, day, 1080, 45, squatsOf));
    const activities = [activityRow(10, localEpoch('2026-12-07', 600), localEpoch('2026-12-07', 660), { type: 'running' })];
    const story = buildYearStory(inputOf({ days: bandDays('2026-12-06', '2026-12-31', { gaps: ['2026-12-18'] }), activities, strength }), 2026, '2026-12-31');
    expect(story?.slides.map((s) => s.kind)).toEqual(['shortOpening', 'nights', 'weeks', 'sessions', 'close']);
    expect(story?.facts).toEqual([
      { kind: 'trainingTime', seconds: 3_600 + 3 * 2_700 },
      { kind: 'strengthSets', sets: 96 },
      { kind: 'sleepPerNight', seconds: 25_800 },
    ]);
    const noStrength = buildYearStory(inputOf({ days: bandDays('2026-12-06', '2026-12-31'), activities }), 2026, '2026-12-31');
    expect(noStrength?.facts.map((f) => f.kind)).toEqual(['trainingTime', 'sleepPerNight']);
  });
});

describe('rules pinned without a change', () => {
  it('counts a leap year as 366 days with a 29-day February', () => {
    expect(yearPeriod(2028, '2029-01-02').days).toBe(366);
    const story = buildYearStory(inputOf({ days: bandDays('2028-01-01', '2028-12-31') }), 2028, '2029-01-02');
    expect(story?.slides[0]).toMatchObject({ kind: 'opening', measured: 366, periodDays: 366 });
    expect(story?.dials[1]).toMatchObject({ month: 2, days: 29, counted: 29, measured: 29 });
  });

  it('never sets an imported first month against a band last month for a value that went the other way', () => {
    const imported = importedDays('2026-01-01', '2026-01-31', { values: () => ({ restingHr: 50 }) });
    const split = mergeStoryDays(sourcesOf({ vendor: imported, days: bandDays('2026-12-01', '2026-12-31', { values: () => ({ restingHr: 60 }) }) }));
    expect(otherWaySlide(split, [])).toBeNull();
    const longer = mergeStoryDays(sourcesOf({ vendor: imported, days: bandDays('2026-02-01', '2026-12-31', { values: () => ({ restingHr: 56 }) }) }));
    expect(otherWaySlide(longer, [])).toBeNull();
  });

  it('keeps the longest of two imported sleeps that are not naps on one day', () => {
    const vendor = importedDays('2026-03-01', '2026-03-01');
    vendor.sleeps = [importedSleep(localEpoch('2026-03-09', 13 * 60), 90, false), importedSleep(localEpoch('2026-03-08', 1410), 400, false)];
    const day = mergeStoryDays(sourcesOf({ vendor })).find((d) => d.day === '2026-03-09');
    expect(day).toMatchObject({ source: 'imported', measured: true, asleepS: 24_000 });
  });
});
