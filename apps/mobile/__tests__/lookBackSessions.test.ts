import { totalSeconds } from '@openhoop/analytics';
import type { WorkoutRecord } from '@openhoop/core';

import { dayEntries, dayStrength, dayTotals } from '@/data/activities';
import { mergeStoryDays } from '@/data/lookBack/storyDays';
import { storySessions } from '@/data/lookBack/sessions';
import type { LookBackSources } from '@/data/lookBack/types';

import { activityRow, bandDays, foundWorkout, importedDays, importedWorkout, localEpoch, sourcesOf, strengthSession } from './support/lookBackData';

const DAY = '2026-03-10';
const NO_DISTANCES: ReadonlyMap<number, number> = new Map();

function sessionsOf(sources: LookBackSources, distances: ReadonlyMap<number, number> = NO_DISTANCES) {
  return storySessions(sources, mergeStoryDays(sources), distances);
}

function withWorkouts(day: string, workouts: WorkoutRecord[]) {
  return bandDays(day, day).map((d) => ({ ...d, workouts }));
}

describe('story sessions', () => {
  it('counts a band-found workout over a logged strength session once, as strength', () => {
    const days = withWorkouts(DAY, [foundWorkout(localEpoch(DAY, 18 * 60), localEpoch(DAY, 19 * 60))]);
    const strength = [strengthSession(1, DAY, 18 * 60 + 5, 50)];
    const sessions = sessionsOf(sourcesOf({ days, strength }));
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ kind: 'strength', countedS: 3_600, source: 'training' });
  });

  it('drops a band-found run that a live run covers', () => {
    const days = withWorkouts(DAY, [foundWorkout(localEpoch(DAY, 7 * 60 + 2), localEpoch(DAY, 7 * 60 + 40), { kind: 'running' })]);
    const activities = [activityRow(3, localEpoch(DAY, 7 * 60), localEpoch(DAY, 7 * 60 + 45), { source: 'live', type: 'running' })];
    const sessions = sessionsOf(sourcesOf({ days, activities }));
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ kind: 'running', countedS: 2_700 });
  });

  it('adds imported workouts only on days the band did not measure', () => {
    const next = '2026-03-11';
    const vendor = {
      ...importedDays(DAY, next),
      workouts: [importedWorkout(localEpoch(DAY, 9 * 60), 30, 'Running'), importedWorkout(localEpoch(next, 9 * 60), 30, 'Running')],
    };
    const mixed = sessionsOf(sourcesOf({ days: bandDays(DAY, DAY), vendor }));
    expect(mixed).toHaveLength(1);
    expect(mixed[0]).toMatchObject({ source: 'imported', day: next, kind: 'running', countedS: 1_800 });
    expect(sessionsOf(sourcesOf({ days: bandDays(DAY, next), vendor }))).toHaveLength(0);
  });

  it.each([
    ['Weightlifting', 'strength'],
    ['Strength Trainer', 'strength'],
    ['Powerlifting', 'strength'],
    ['Spin', 'cycling'],
    ['Assault Bike', 'cycling'],
    ['Hiking/Rucking', 'hiking'],
    ['Soccer', 'football'],
    ['HIIT', 'hiit'],
    ['American Football', 'other'],
    ['Rowing', 'other'],
    ['constructor', 'other'],
    [null, 'other'],
  ])('reads the imported activity %s as %s', (name, kind) => {
    const vendor = { ...importedDays(DAY, DAY), workouts: [importedWorkout(localEpoch(DAY, 9 * 60), 30, name)] };
    expect(sessionsOf(sourcesOf({ vendor }))).toMatchObject([{ kind, source: 'imported' }]);
  });

  it('drops a band workout whose edit was deleted', () => {
    const found = foundWorkout(localEpoch(DAY, 17 * 60), localEpoch(DAY, 18 * 60));
    const days = withWorkouts(DAY, [found]);
    expect(sessionsOf(sourcesOf({ days }))).toHaveLength(1);
    const deleted = activityRow(5, found.start, found.end, { source: 'auto', detectedStart: found.start, deletedAt: found.end + 60 });
    expect(sessionsOf(sourcesOf({ days, activities: [deleted] }))).toHaveLength(0);
  });

  it('splits overlapping time between kinds so the parts add up to the day', () => {
    const activities = [
      activityRow(1, localEpoch(DAY, 10 * 60), localEpoch(DAY, 11 * 60), { type: 'walking' }),
      activityRow(2, localEpoch(DAY, 10 * 60 + 30), localEpoch(DAY, 11 * 60 + 30), { type: 'cycling' }),
    ];
    const days = bandDays(DAY, DAY);
    const sessions = sessionsOf(sourcesOf({ days, activities }));
    expect(sessions.map((s) => [s.kind, s.countedS])).toEqual([
      ['walking', 3_600],
      ['cycling', 1_800],
    ]);
    const [day] = days;
    if (day === undefined) throw new Error('no day');
    expect(sessions.reduce((sum, s) => sum + s.countedS, 0)).toBe(dayTotals(dayEntries(days, day, activities)).seconds);
    expect(totalSeconds(sessions)).toBe(5_400);
  });

  it('attaches the route distance of an activity', () => {
    const activities = [activityRow(7, localEpoch(DAY, 7 * 60), localEpoch(DAY, 8 * 60), { type: 'running' })];
    const sessions = sessionsOf(sourcesOf({ days: bandDays(DAY, DAY), activities }), new Map([[7, 74_000]]));
    expect(sessions[0]).toMatchObject({ distanceM: 74_000, kind: 'running' });
  });

  it('counts a finished strength session on a day without a day record', () => {
    const strength = [strengthSession(1, DAY, 18 * 60, 45), strengthSession(2, DAY, 20 * 60, 30, [], { endedAt: null })];
    const sessions = sessionsOf(sourcesOf({ strength }));
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ key: 's:1', kind: 'strength', countedS: 2_700 });
    expect(dayStrength(strength, DAY)).toHaveLength(1);
  });

  it('counts an own activity on a day with no record under the record the Training list shows it on', () => {
    const records = [...bandDays('2026-03-09', '2026-03-09'), ...bandDays('2026-03-11', '2026-03-11')];
    const activities = [activityRow(5, localEpoch('2026-03-10', 7 * 60), localEpoch('2026-03-10', 8 * 60), { type: 'running' })];
    const listed = records.flatMap((record) => dayEntries(records, record, activities).map((entry) => ({ day: record.day, key: entry.key })));
    const sessions = sessionsOf(sourcesOf({ days: records, activities }));
    expect(listed).toHaveLength(1);
    expect(sessions.map((s) => ({ day: s.day, key: s.key }))).toEqual(listed);
    expect(sessions[0]).toMatchObject({ day: '2026-03-09', countedS: 3_600 });
  });

  it('does not count an own activity outside every day record, as the Training list does not show it', () => {
    const records = bandDays('2026-03-09', '2026-03-10');
    const activities = [
      activityRow(5, localEpoch('2026-03-12', 7 * 60), localEpoch('2026-03-12', 8 * 60), { type: 'running' }),
      activityRow(6, localEpoch('2026-03-05', 7 * 60), localEpoch('2026-03-05', 8 * 60), { type: 'running' }),
    ];
    expect(records.flatMap((record) => dayEntries(records, record, activities))).toHaveLength(0);
    expect(sessionsOf(sourcesOf({ days: records, activities }))).toHaveLength(0);
  });
});
