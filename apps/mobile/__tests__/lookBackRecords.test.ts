import { buildYearStory } from '@/data/lookBack/buildYearStory';
import { longestMeasuredRun, recordsSlide } from '@/data/lookBack/records';

import { FULL_GAPS, activityRow, bandDays, foundWorkout, importedDays, inputOf, localEpoch, strengthSession, strengthSet } from './support/lookBackData';

describe('longest measured run', () => {
  it('finds the 96-day run from 2 June to 5 September', () => {
    const input = inputOf({ days: bandDays('2026-01-01', '2026-12-31', { gaps: FULL_GAPS }) });
    expect(longestMeasuredRun(input.days, 2026)).toEqual({ days: 96, first: '2026-06-02', last: '2026-09-05', source: 'band' });
  });

  it('puts the run into the month dials', () => {
    const input = inputOf({ days: bandDays('2026-01-01', '2026-12-31', { gaps: FULL_GAPS }) });
    const story = buildYearStory(input, 2026, '2027-01-02');
    const all = (length: number): number[] => Array.from({ length }, (_, index) => index + 1);
    expect(story?.dials.map((d) => d.run)).toEqual([[], [], [], [], [], all(30).slice(1), all(31), all(31), all(5), [], [], []]);
    expect(story?.slides.find((s) => s.kind === 'run')).toEqual({ kind: 'run', days: 96, first: '2026-06-02', last: '2026-09-05', source: 'band' });
  });

  it('lets a run cross sources and says so', () => {
    const input = inputOf({ days: bandDays('2026-03-01', '2026-03-10'), vendor: importedDays('2026-02-20', '2026-02-28') });
    expect(longestMeasuredRun(input.days, 2026)).toEqual({ days: 19, first: '2026-02-20', last: '2026-03-10', source: 'both' });
  });

  it('gives a tie to the earliest run', () => {
    const input = inputOf({ days: bandDays('2026-01-01', '2026-01-31', { gaps: ['2026-01-11', '2026-01-21'] }) });
    expect(longestMeasuredRun(input.days, 2026)).toMatchObject({ days: 10, first: '2026-01-01' });
  });

  it('does not count days of another year', () => {
    const input = inputOf({ days: bandDays('2025-12-01', '2026-01-05') });
    expect(longestMeasuredRun(input.days, 2026)).toBeNull();
    expect(longestMeasuredRun(input.days, 2025)).toMatchObject({ days: 31, first: '2025-12-01', last: '2025-12-31' });
  });

  it('leaves the run out under 7 days', () => {
    expect(longestMeasuredRun(inputOf({ days: bandDays('2026-03-01', '2026-03-06') }).days, 2026)).toBeNull();
    expect(longestMeasuredRun(inputOf({ days: bandDays('2026-03-01', '2026-03-07') }).days, 2026)).toMatchObject({ days: 7 });
  });
});

describe('own records', () => {
  const stepsOn = (historyStart: string, beatDay: string, steps: number) =>
    inputOf({ days: [...bandDays(historyStart, '2026-05-02'), ...bandDays(beatDay, beatDay, { values: () => ({ steps }) })] });

  it('counts a record only after 60 earlier measured days', () => {
    const counted = recordsSlide(stepsOn('2025-01-01', '2026-05-03', 28_410), 2026);
    expect(counted).toEqual({ kind: 'records', beats: 1, rows: [{ type: 'steps', value: 28_410, day: '2026-05-03' }], earlierYear: 2025 });
    const sixty = recordsSlide(stepsOn('2026-03-04', '2026-05-03', 28_410), 2026);
    expect(sixty).toMatchObject({ beats: 1, earlierYear: null });
    expect(recordsSlide(stepsOn('2026-03-05', '2026-05-03', 28_410), 2026)).toBeNull();
  });

  it('never counts the first value ever as beating a best', () => {
    const input = inputOf({ days: bandDays('2026-01-01', '2026-06-30'), activities: [activityRow(1, localEpoch('2026-05-01', 600), localEpoch('2026-05-01', 780), { type: 'cycling' })] }, new Map([[1, 90_000]]));
    expect(recordsSlide(input, 2026)).toBeNull();
  });

  it('ranks a ride by distance and lists newest first, at most three', () => {
    const rides = [
      activityRow(1, localEpoch('2026-04-10', 600), localEpoch('2026-04-10', 900), { type: 'cycling' }),
      activityRow(2, localEpoch('2026-08-14', 600), localEpoch('2026-08-14', 780), { type: 'cycling' }),
    ];
    const distances = new Map([
      [1, 60_000],
      [2, 74_000],
    ]);
    const onlyRides = inputOf({ days: bandDays('2025-10-01', '2026-12-31'), activities: rides }, distances);
    expect(recordsSlide(onlyRides, 2026)).toMatchObject({
      beats: 1,
      rows: [{ type: 'session', kind: 'cycling', measure: 'distance', value: 74_000, day: '2026-08-14' }],
    });

    const sets = (weight: number) => [strengthSet('Squat', 'quads', weight, 5), strengthSet('Warm-up', 'quads', 300, 1, { phase: 'warmup' })];
    const input = inputOf(
      {
        days: bandDays('2025-10-01', '2026-12-31', {
          values: (day) => (day === '2026-09-01' ? { steps: 28_000 } : day === '2026-10-05' ? { asleepS: 36_000 } : {}),
        }),
        activities: rides,
        strength: [strengthSession(1, '2026-03-02', 1080, 45, sets(100)), strengthSession(2, '2026-11-02', 1080, 45, sets(120))],
      },
      distances,
    );
    const slide = recordsSlide(input, 2026);
    if (slide?.kind !== 'records') throw new Error('no records slide');
    expect(slide.beats).toBe(4);
    expect(slide.rows).toEqual([
      { type: 'set', exerciseName: 'Squat', weightKg: 120, reps: 5, day: '2026-11-02' },
      { type: 'sleep', value: 36_000, day: '2026-10-05' },
      { type: 'steps', value: 28_000, day: '2026-09-01' },
    ]);
  });

  it('ranks a kind by time when none of its sessions had a route', () => {
    const runs = [
      activityRow(1, localEpoch('2026-04-10', 600), localEpoch('2026-04-10', 660), { type: 'running' }),
      activityRow(2, localEpoch('2026-05-10', 600), localEpoch('2026-05-10', 720), { type: 'running' }),
    ];
    const slide = recordsSlide(inputOf({ days: bandDays('2026-01-01', '2026-12-31'), activities: runs }), 2026);
    expect(slide).toMatchObject({ rows: [{ type: 'session', kind: 'running', measure: 'time', value: 7_200, day: '2026-05-10' }] });
  });

  it('shows only records set in the year, and none set later', () => {
    const rides = [
      activityRow(1, localEpoch('2025-04-10', 600), localEpoch('2025-04-10', 900), { type: 'cycling' }),
      activityRow(2, localEpoch('2025-08-14', 600), localEpoch('2025-08-14', 780), { type: 'cycling' }),
      activityRow(3, localEpoch('2026-08-14', 600), localEpoch('2026-08-14', 780), { type: 'cycling' }),
    ];
    const distances = new Map([
      [1, 60_000],
      [2, 74_000],
      [3, 80_000],
    ]);
    const input = inputOf({ days: bandDays('2025-01-01', '2026-12-31'), activities: rides }, distances);
    expect(recordsSlide(input, 2025)).toMatchObject({ beats: 1, rows: [{ value: 74_000, day: '2025-08-14' }] });
    expect(recordsSlide(input, 2026)).toMatchObject({ beats: 1, rows: [{ value: 80_000, day: '2026-08-14' }] });
  });

  it('ranks a time record by the session own length, not the time it was left with', () => {
    const days = bandDays('2026-01-01', '2026-12-31').map((d) => (d.day === '2026-05-10' ? { ...d, workouts: [foundWorkout(localEpoch('2026-05-10', 18 * 60), localEpoch('2026-05-10', 19 * 60))] } : d));
    const strength = [strengthSession(1, '2026-04-10', 18 * 60, 40), strengthSession(2, '2026-05-10', 18 * 60 + 5, 50)];
    const slide = recordsSlide(inputOf({ days, strength }), 2026);
    expect(slide).toMatchObject({ beats: 1, rows: [{ type: 'session', kind: 'strength', measure: 'time', value: 3_000, day: '2026-05-10' }] });
  });
});
