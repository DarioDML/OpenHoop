import type { WorkoutKind } from '@openhoop/analytics';
import type { ActivityRow, DayRecord, StrengthSession, WorkoutRecord } from '@openhoop/core';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import {
  dayEntries,
  dayItems,
  dayOfActivity,
  dayStrength,
  dayTotals,
  defaultForm,
  detectedWorkoutFor,
  entryById,
  entryForWorkout,
  keepSeconds,
  matchesActivitySearch,
  parseClock,
  parseIdParam,
  recentActivityTypes,
  validateActivityForm,
  type ActivityEntry,
  type ActivityForm,
} from '@/data/activities';
import { createFixtureDays } from '@/data/fixtureSource';
import { defaultUserData } from '@/data/userData';
import { activeSeconds, hudFor, IDLE_SESSION, liveReducer, sessionWindow, type LiveSession } from '@/data/liveSession';
import { deviceTzOffsetS, unixToIsoDate } from '@/lib/dates';
import { toDisplayLoad } from '@/lib/loadDisplay';
import { translate } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { entryTitle } from '@/ui/activity/entries';

import { FIXTURE_NOW, withAppData } from './support/appData';

let mockParams: Record<string, string> = {};

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import AddActivityScreen from '@/app/activity/add';
import ActivityDetailsScreen from '@/app/activity/details';
import EditActivityScreen from '@/app/activity/edit';
import LiveActivityScreen from '@/app/activity/live';
import LoadScreen from '@/app/(tabs)/training';

const days = createFixtureDays(FIXTURE_NOW);
const NOW_S = Math.floor(FIXTURE_NOW.getTime() / 1000);
const TZ = 0;

function lastDay(): DayRecord {
  const day = days[days.length - 1];
  if (day === undefined) throw new Error('fixture has no days');
  return day;
}

function dayWithWorkout(): DayRecord {
  const day = [...days].reverse().find((d) => d.workouts.some((w) => w.source === 'auto'));
  if (day === undefined) throw new Error('fixture has no detected workout');
  return day;
}

function activity(over: Partial<ActivityRow> = {}): ActivityRow {
  const day = lastDay();
  return {
    id: 7,
    deviceId: 1,
    source: 'manual',
    detectedStart: null,
    type: 'cycling',
    start: day.start + 3600,
    end: day.start + 5400,
    paused: [],
    note: null,
    deletedAt: null,
    metrics: { activeS: 1800, load: 6.2, loadReason: null, zoneSeconds: [0, 300, 600, 600, 300, 0], avgHr: 141, maxHr: 172, hrSeconds: 1800, activeMinutes: { totalMinutes: 30, measuredMinutes: 30, thresholdBpm: 112, activeHr: [{ bpm: 141, minutes: 30 }] } },
    createdAt: 1,
    updatedAt: 1,
    ...over,
  };
}

function form(over: Partial<ActivityForm> = {}): ActivityForm {
  return { type: 'running', date: '2026-11-24', startTime: '07:00', endTime: '07:45', note: '', ...over };
}

beforeEach(() => {
  mockParams = {};
  jest.clearAllMocks();
});

describe('activity form validation', () => {
  it('accepts a valid past activity and trims the note', () => {
    const result = validateActivityForm(form({ note: '  tempo  ' }), NOW_S, TZ);
    expect(result).toEqual({
      ok: true,
      value: { type: 'running', start: Date.UTC(2026, 10, 24, 7, 0) / 1000, end: Date.UTC(2026, 10, 24, 7, 45) / 1000, note: 'tempo' },
    });
  });

  it('rejects unknown types, bad dates and bad times', () => {
    expect(validateActivityForm(form({ type: 'skydiving' }), NOW_S, TZ)).toEqual({ ok: false, error: 'type' });
    expect(validateActivityForm(form({ date: '2026-02-30' }), NOW_S, TZ)).toEqual({ ok: false, error: 'date' });
    expect(validateActivityForm(form({ startTime: '25:00' }), NOW_S, TZ)).toEqual({ ok: false, error: 'start' });
    expect(validateActivityForm(form({ endTime: '7.45' }), NOW_S, TZ)).toEqual({ ok: false, error: 'end' });
  });

  it('requires the end after the start, in the past, and within limits', () => {
    expect(validateActivityForm(form({ endTime: '06:59' }), NOW_S, TZ)).toEqual({ ok: false, error: 'endBeforeStart' });
    const overnight = validateActivityForm(form({ date: '2026-11-23', startTime: '23:30', endTime: '00:30' }), NOW_S, TZ);
    expect(overnight).toMatchObject({ ok: true, value: { start: Date.UTC(2026, 10, 23, 23, 30) / 1000, end: Date.UTC(2026, 10, 24, 0, 30) / 1000 } });
    expect(validateActivityForm(form({ endTime: '07:00' }), NOW_S, TZ)).toEqual({ ok: false, error: 'endBeforeStart' });
    expect(validateActivityForm(form({ date: '2026-11-25', startTime: '11:00', endTime: '13:00' }), NOW_S, TZ)).toEqual({ ok: false, error: 'future' });
    expect(validateActivityForm(form({ note: 'x'.repeat(501) }), NOW_S, TZ)).toEqual({ ok: false, error: 'note' });
  });

  it('parses clocks and route ids strictly', () => {
    expect(parseClock('7:05')).toBe(7 * 3600 + 300);
    expect(parseClock('07:60')).toBeNull();
    expect(parseIdParam('12')).toBe(12);
    expect(parseIdParam('0')).toBeNull();
    expect(parseIdParam(['12'])).toBeNull();
    expect(parseIdParam('1e3')).toBeNull();
  });

  it('builds a default form ending now', () => {
    const f = defaultForm('yoga', NOW_S, TZ);
    expect(f).toEqual({ type: 'yoga', date: '2026-11-25', startTime: '11:00', endTime: '12:00', note: '' });
    expect(validateActivityForm(f, NOW_S, TZ).ok).toBe(true);
  });
});

describe('activity picker helpers', () => {
  it('lists recent types newest first, once each, skipping deleted rows and unknown types', () => {
    const rows = [
      activity({ id: 1, type: 'walking', start: 100 }),
      activity({ id: 2, type: 'running', start: 400 }),
      activity({ id: 3, type: 'walking', start: 300 }),
      activity({ id: 4, type: 'yoga', start: 500, deletedAt: 1 }),
      activity({ id: 5, type: 'unicycle', start: 600 }),
      activity({ id: 6, type: 'padel', start: 200 }),
    ];
    expect(recentActivityTypes(rows)).toEqual(['running', 'walking', 'padel']);
    expect(recentActivityTypes(rows, 1)).toEqual(['running']);
    expect(recentActivityTypes([])).toEqual([]);
  });

  it('matches the search in any case and shows everything for an empty search', () => {
    expect(matchesActivitySearch('Running', '  RUN ')).toBe(true);
    expect(matchesActivitySearch('Running', 'yoga')).toBe(false);
    expect(matchesActivitySearch('Running', '   ')).toBe(true);
  });
});

describe('editing keeps second precision', () => {
  it('keeps the original seconds when a time was not changed', () => {
    expect(keepSeconds({ start: 1037, end: 4237 }, { start: 1020, end: 4200 })).toEqual({ start: 1037, end: 4237 });
    expect(keepSeconds({ start: 1037, end: 4237 }, { start: 1020, end: 4800 })).toEqual({ start: 1037, end: 4800 });
    expect(keepSeconds({ start: 1037, end: 4237 }, { start: 1620, end: 4200 })).toEqual({ start: 1620, end: 4237 });
  });
});

describe('day entries', () => {
  it('lists own activities on their day next to detected workouts', () => {
    const day = lastDay();
    const entries = dayEntries(days, day, [activity()]);
    expect(entries.some((e) => e.key === 'a:7' && e.kind === 'manual' && e.type === 'cycling')).toBe(true);
    expect(entries.length).toBe(day.workouts.length + 1);
    expect(dayOfActivity(days, day.start + 10)?.day).toBe(day.day);
  });

  it('applies edits and deletions of a detected workout without touching the record', () => {
    const day = dayWithWorkout();
    const workout = day.workouts.find((w) => w.source === 'auto');
    if (workout === undefined) throw new Error('no detected workout');
    const edited = activity({ id: 9, source: 'auto', detectedStart: workout.start, type: 'padel', start: workout.start, end: workout.end });
    expect(dayEntries(days, day, [edited]).find((e) => e.detectedStart === workout.start)).toMatchObject({ kind: 'edited', type: 'padel', id: 9 });
    expect(dayEntries(days, day, [{ ...edited, deletedAt: 5 }]).some((e) => e.detectedStart === workout.start)).toBe(false);
    expect(entryForWorkout([{ ...edited, deletedAt: 5 }], workout)).toBeNull();
    expect(entryForWorkout([], workout)).toMatchObject({ kind: 'detected', hasLoad: false });
    expect(day.workouts).toContain(workout);
  });

  it('keeps an edit or deletion when a later detection moves the start', () => {
    const day = dayWithWorkout();
    const workout = day.workouts.find((w) => w.source === 'auto');
    if (workout === undefined) throw new Error('no detected workout');
    const moved: WorkoutRecord = { ...workout, start: workout.start - 240 };
    const again: DayRecord = { ...day, workouts: day.workouts.map((w) => (w === workout ? moved : w)) };
    const edited = activity({ id: 9, source: 'auto', detectedStart: workout.start, type: 'padel', start: workout.start, end: workout.end });
    const entries = dayEntries(days, again, [edited]);
    expect(entries.filter((e) => e.id === 9)).toEqual([expect.objectContaining({ kind: 'edited', type: 'padel' })]);
    expect(entries.some((e) => e.key === `w:${moved.start}`)).toBe(false);
    expect(dayEntries(days, again, [{ ...edited, deletedAt: 5 }]).some((e) => e.key === `w:${moved.start}` || e.id === 9)).toBe(false);
    expect(entryForWorkout([edited], moved, again.workouts)).toMatchObject({ kind: 'edited', id: 9 });
    expect(entryForWorkout([{ ...edited, deletedAt: 5 }], moved, again.workouts)).toBeNull();
    const entry = entryById([edited], 9);
    if (entry === null) throw new Error('edit not found');
    expect(detectedWorkoutFor(days.map((d) => (d === day ? again : d)), [edited], entry)).toBe(moved);
  });

  it('shows the kept edit when a joined workout also covers a deleted one', () => {
    const day = dayWithWorkout();
    const workout = day.workouts.find((w) => w.source === 'auto');
    if (workout === undefined) throw new Error('no detected workout');
    const middle = Math.round((workout.start + workout.end) / 2);
    const removed = activity({ id: 8, source: 'auto', detectedStart: workout.start, start: workout.start, end: middle, deletedAt: 5 });
    const edited = activity({ id: 9, source: 'auto', detectedStart: middle + 60, type: 'padel', start: middle + 60, end: workout.end });
    const entries = dayEntries(days, day, [removed, edited]);
    expect(entries.filter((e) => e.id === 9)).toEqual([expect.objectContaining({ kind: 'edited', type: 'padel' })]);
    expect(entries.some((e) => e.id === 8)).toBe(false);
  });

  it('does not hand an edit to a workout that only touches it', () => {
    const day = dayWithWorkout();
    const workout = day.workouts.find((w) => w.source === 'auto');
    if (workout === undefined) throw new Error('no detected workout');
    const length = workout.end - workout.start;
    const later: WorkoutRecord = { ...workout, start: workout.end - 60, end: workout.end - 60 + length };
    const again: DayRecord = { ...day, workouts: day.workouts.map((w) => (w === workout ? later : w)) };
    const edited = activity({ id: 9, source: 'auto', detectedStart: workout.start, type: 'padel', start: workout.start, end: workout.end });
    expect(dayEntries(days, again, [edited]).find((e) => e.key === `w:${later.start}`)).toMatchObject({ kind: 'detected' });
    expect(entryForWorkout([edited], later, again.workouts)).toMatchObject({ kind: 'detected' });
  });

  it('gives one edit to the workout it overlaps most', () => {
    const day = dayWithWorkout();
    const workout = day.workouts.find((w) => w.source === 'auto');
    if (workout === undefined) throw new Error('no detected workout');
    const cut = workout.start + Math.round((workout.end - workout.start) * 0.6);
    const first: WorkoutRecord = { ...workout, end: cut };
    const second: WorkoutRecord = { ...workout, start: cut + 1 };
    const again: DayRecord = { ...day, workouts: day.workouts.flatMap((w) => (w === workout ? [first, second] : [w])) };
    const edited = activity({ id: 9, source: 'auto', detectedStart: workout.start - 999, type: 'padel', start: workout.start, end: workout.end });
    const entries = dayEntries(days, again, [edited]);
    expect(entries.filter((e) => e.id === 9)).toHaveLength(1);
    expect(entries.find((e) => e.key === `w:${second.start}`)).toMatchObject({ kind: 'detected' });
    expect(entryForWorkout([edited], first, again.workouts)).toMatchObject({ id: 9 });
    expect(entryForWorkout([edited], second, again.workouts)).toMatchObject({ kind: 'detected' });
  });

  it('shows one entry when a logged activity covers a detected workout, and counts the overlap once', () => {
    const day = dayWithWorkout();
    const workout = day.workouts.find((w) => w.source === 'auto');
    if (workout === undefined) throw new Error('no detected workout');
    const logged = activity({ id: 11, start: workout.start - 300, end: workout.end + 300 });
    const entries = dayEntries(days, day, [logged]);
    expect(entries.some((e) => e.key === `w:${workout.start}`)).toBe(false);
    expect(entries.some((e) => e.key === 'a:11')).toBe(true);
    const partial = activity({ id: 12, start: workout.end - 60, end: workout.end + 1800 });
    const both = dayEntries(days, day, [partial]).filter((e) => e.key === 'a:12' || e.key === `w:${workout.start}`);
    expect(both).toHaveLength(2);
    expect(dayTotals(both).seconds).toBe(partial.end - workout.start);
  });

  it('hides deleted own activities and finds them by id', () => {
    expect(entryById([activity({ deletedAt: 3 })], 7)).toBeNull();
    expect(entryById([activity({ source: 'live' })], 7)).toMatchObject({ kind: 'live', hasLoad: true });
    expect(dayEntries(days, lastDay(), [activity({ deletedAt: 3 })]).some((e) => e.id === 7)).toBe(false);
  });
});

describe('kind of a detected workout', () => {
  const en: TFunction = (key, params) => translate('en', key, params);

  function kinded(kind: WorkoutKind | undefined): { all: DayRecord[]; day: DayRecord; workout: WorkoutRecord; index: number } {
    const plain = dayWithWorkout();
    const index = plain.workouts.findIndex((w) => w.source === 'auto');
    const original = plain.workouts[index];
    if (original === undefined) throw new Error('no detected workout');
    const workout: WorkoutRecord = { ...original, possible: false, ...(kind === undefined ? {} : { kind }) };
    const day: DayRecord = { ...plain, workouts: plain.workouts.map((w, i) => (i === index ? workout : w)) };
    return { all: days.map((d) => (d === plain ? day : d)), day, workout, index };
  }

  it('shows the detected kind as the type, with the translated type name as the title', () => {
    const { all, day, workout } = kinded('running');
    const entry = dayEntries(all, day, []).find((e) => e.key === `w:${workout.start}`);
    expect(entry).toMatchObject({ kind: 'detected', type: 'running', label: null });
    if (entry === undefined) throw new Error('entry missing');
    expect(entryTitle(en, entry)).toBe('Running');
    expect(entryForWorkout([], kinded('walking').workout)?.type).toBe('walking');
  });

  it('keeps the generic title for a workout without a kind', () => {
    const { all, day, workout } = kinded(undefined);
    const entry = dayEntries(all, day, []).find((e) => e.key === `w:${workout.start}`);
    if (entry === undefined) throw new Error('entry missing');
    expect(entry.type).toBeNull();
    expect(entryTitle(en, entry)).toBe('Workout');
  });

  it("keeps the user's own type over the detected kind", () => {
    const { all, day, workout } = kinded('running');
    const edited = activity({ id: 9, source: 'auto', detectedStart: workout.start, type: 'walking', start: workout.start, end: workout.end });
    expect(dayEntries(all, day, [edited]).filter((e) => e.detectedStart === workout.start)).toEqual([expect.objectContaining({ kind: 'edited', type: 'walking', id: 9 })]);
    expect(entryForWorkout([edited], workout)).toMatchObject({ kind: 'edited', type: 'walking' });
  });

  it('keeps "Other" when the user set an edited workout back to no type', () => {
    const { all, day, workout } = kinded('running');
    const edited = activity({ id: 9, source: 'auto', detectedStart: workout.start, type: 'other', start: workout.start, end: workout.end });
    const entry = dayEntries(all, day, [edited]).find((e) => e.detectedStart === workout.start);
    expect(entry).toMatchObject({ kind: 'edited', type: 'other' });
    if (entry === undefined) throw new Error('entry missing');
    expect(entryTitle(en, entry)).toBe('Other');
  });

  it('prefills the edit form with the detected kind', async () => {
    const { all, day, workout, index } = kinded('walking');
    mockParams = { day: day.day, index: String(index) };
    const saveActivity = jest.fn(async () => 3);
    await render(withAppData(<EditActivityScreen />, 'en', { days: all, saveActivity }));
    await fireEvent.press(screen.getByTestId('edit-save'));
    await waitFor(() => expect(saveActivity).toHaveBeenCalledWith(expect.objectContaining({ source: 'auto', detectedStart: workout.start, type: 'walking' }), undefined));
  });

  it('titles the details screen with the detected kind', async () => {
    const { all, day, index } = kinded('running');
    mockParams = { day: day.day, index: String(index) };
    await render(withAppData(<ActivityDetailsScreen />, 'en', { days: all }));
    expect(screen.getAllByText('Running').length).toBeGreaterThan(0);
    expect(screen.queryByText('Workout')).toBeNull();
  });
});

describe('strength sessions in the day list', () => {
  const strengthSession = (id: number, day: string, startedAt: number, endedAt: number | null): StrengthSession => ({
    id,
    templateId: null,
    name: 'Push day',
    day,
    startedAt,
    endedAt,
    sessionRpe: null, motionCursor: null, tombstones: [],
    exercises: [],
    sets: [
      { id: id * 10, sessionId: id, doneAt: startedAt + 60, exerciseKey: 'lib:bench', exerciseName: 'Bench press', muscle: 'chest', reps: 8, weightKg: 60, rpe: null, source: 'manual', detected: null },
      { id: id * 10 + 1, sessionId: id, doneAt: startedAt + 120, exerciseKey: 'lib:bench', exerciseName: 'Bench press', muscle: 'chest', reps: 6, weightKg: 70, rpe: null, source: 'manual', detected: null },
    ],
  });

  it('lists finished sessions of that day with their sets and volume', () => {
    const day = lastDay();
    const sessions = [strengthSession(1, day.day, day.start + 3600, day.start + 3600 + 45 * 60), strengthSession(2, day.day, day.start + 7200, null), strengthSession(3, '2000-01-01', 0, 60)];
    expect(dayStrength(sessions, day.day)).toEqual([{ key: 's:1', sessionId: 1, name: 'Push day', start: day.start + 3600, end: day.start + 3600 + 45 * 60, sets: 2, volumeKg: 8 * 60 + 6 * 70 }]);
  });

  it('sorts activities and strength sessions by start time and counts overlaps once', () => {
    const day = lastDay();
    const logged = activity({ id: 21, start: day.start + 3000, end: day.start + 4000 });
    const entries = dayEntries(days, day, [logged]).filter((e) => e.key === 'a:21');
    const strength = dayStrength([strengthSession(4, day.day, day.start + 3500, day.start + 5000)], day.day);
    const items = dayItems(entries, strength);
    expect(items.map((item) => item.key)).toEqual(['a:21', 's:4']);
    expect(dayTotals(entries, strength)).toEqual({ count: 2, seconds: 2000 });
    expect(dayTotals(entries)).toEqual({ count: 1, seconds: 1000 });
  });
});

describe('a band workout during a strength session', () => {
  const lifting = (start: number, end: number): StrengthSession => ({ id: 8, templateId: null, name: 'Legs', day: lastDay().day, startedAt: start, endedAt: end, sessionRpe: null, motionCursor: null, tombstones: [], exercises: [], sets: [] });

  it('is tagged as the same session when it overlaps by half or more, and counted once', () => {
    const day = dayWithWorkout();
    const workout = day.workouts.find((w) => w.source === 'auto');
    if (workout === undefined) throw new Error('no detected workout');
    const entries = dayEntries(days, day, []).filter((e) => e.key === `w:${workout.start}`);
    const length = workout.end - workout.start;
    const strength = dayStrength([{ ...lifting(workout.start + Math.floor(length / 4), workout.end + 600), day: day.day }], day.day);
    const items = dayItems(entries, strength);
    const band = items.find((item) => item.kind === 'activity');
    expect(band).toMatchObject({ kind: 'activity', sameAs: 'Legs' });
    expect(dayTotals(entries, strength).count).toBe(1);
  });

  it('counts a short lift inside a long detected block as the same session', () => {
    const day = lastDay();
    const start = day.start + 8 * 3600;
    const base = dayEntries(days, day, [activity()])[0];
    if (base === undefined) throw new Error('fixture');
    const block: ActivityEntry = { ...base, key: 'w:long', kind: 'detected', id: null, detectedStart: start, start, end: start + 75 * 60 };
    const lift = dayStrength([{ ...lifting(start + 20 * 60, start + 50 * 60), day: day.day }], day.day);
    expect(dayItems([block], lift).find((item) => item.kind === 'activity')).toMatchObject({ sameAs: 'Legs' });
    expect(dayTotals([block], lift).count).toBe(1);
  });

  it('does not let a stray two-minute lift swallow a long detected run', () => {
    const day = lastDay();
    const start = day.start + 8 * 3600;
    const base = dayEntries(days, day, [activity()])[0];
    if (base === undefined) throw new Error('fixture');
    const run: ActivityEntry = { ...base, key: 'w:run', kind: 'detected', id: null, detectedStart: start, start, end: start + 60 * 60 };
    const stray = dayStrength([{ ...lifting(start + 20 * 60, start + 22 * 60), day: day.day }], day.day);
    expect(dayItems([run], stray).find((item) => item.kind === 'activity')).toMatchObject({ sameAs: null });
    expect(dayTotals([run], stray).count).toBe(2);
    const floor = dayStrength([{ ...lifting(start + 20 * 60, start + 30 * 60), day: day.day }], day.day);
    expect(dayTotals([run], floor).count).toBe(1);
  });

  it('counts a short strength block inside a detected run once', () => {
    const day = lastDay();
    const start = day.start + 8 * 3600;
    const base = dayEntries(days, day, [activity()])[0];
    if (base === undefined) throw new Error('fixture');
    const run: ActivityEntry = { ...base, key: 'w:run', kind: 'detected', id: null, detectedStart: start, start, end: start + 60 * 60 };
    const block = dayStrength([{ ...lifting(start + 20 * 60, start + 27 * 60), day: day.day }], day.day);
    expect(dayItems([run], block).find((item) => item.kind === 'activity')).toMatchObject({ sameAs: 'Legs' });
    expect(dayTotals([run], block).count).toBe(1);
  });

  it('stays its own session below half an overlap, or once edited', () => {
    const day = dayWithWorkout();
    const workout = day.workouts.find((w) => w.source === 'auto');
    if (workout === undefined) throw new Error('no detected workout');
    const entries = dayEntries(days, day, []).filter((e) => e.key === `w:${workout.start}`);
    const short = dayStrength([{ ...lifting(workout.end - 300, workout.end + 1800), day: day.day }], day.day);
    expect(dayItems(entries, short).find((item) => item.kind === 'activity')).toMatchObject({ sameAs: null });
    expect(dayTotals(entries, short).count).toBe(2);
    const edited = dayEntries(days, day, [activity({ id: 31, source: 'auto', detectedStart: workout.start, start: workout.start, end: workout.end })]).filter((e) => e.detectedStart === workout.start);
    const full = dayStrength([{ ...lifting(workout.start, workout.end), day: day.day }], day.day);
    expect(dayItems(edited, full).find((item) => item.kind === 'activity')).toMatchObject({ sameAs: null });
    expect(dayTotals(edited, full).count).toBe(2);
  });
});

describe('live session', () => {
  const T = 1_800_000_000;

  function run(events: Parameters<typeof liveReducer>[1][]): LiveSession {
    return events.reduce(liveReducer, IDLE_SESSION);
  }

  it('starts, pauses, resumes and stops with the paused time left out', () => {
    const s = run([
      { kind: 'start', at: T },
      { kind: 'pause', at: T + 60 },
      { kind: 'beat', at: T + 70, hr: 150 },
      { kind: 'resume', at: T + 120 },
      { kind: 'stop', at: T + 300 },
    ]);
    expect(s).toMatchObject({ phase: 'stopped', startedAt: T, endedAt: T + 300, paused: [{ start: T + 60, end: T + 120 }], points: [] });
    expect(activeSeconds(s, T + 999)).toBe(240);
  });

  it('closes an open pause on stop and while measuring', () => {
    const paused = run([{ kind: 'start', at: T }, { kind: 'pause', at: T + 100 }]);
    expect(sessionWindow(paused, T + 160)).toEqual({ window: { start: T, end: T + 160 }, paused: [{ start: T + 100, end: T + 160 }] });
    expect(activeSeconds(paused, T + 160)).toBe(100);
    expect(liveReducer(paused, { kind: 'stop', at: T + 200 }).paused).toEqual([{ start: T + 100, end: T + 200 }]);
  });

  it('keeps one beat per second and ignores beats outside a running session', () => {
    const s = run([
      { kind: 'beat', at: T, hr: 100 },
      { kind: 'start', at: T },
      { kind: 'beat', at: T + 1.2, hr: 120 },
      { kind: 'beat', at: T + 1.8, hr: 122 },
      { kind: 'beat', at: T + 2, hr: 0 },
      { kind: 'beat', at: T + 3, hr: 125 },
    ]);
    expect(s.points).toEqual([
      { t: T + 1, hr: 122 },
      { t: T + 3, hr: 125 },
    ]);
    expect(liveReducer(s, { kind: 'start', at: T + 9 })).toBe(s);
    expect(liveReducer(IDLE_SESSION, { kind: 'stop', at: T })).toBe(IDLE_SESSION);
  });

  it('computes running load, zone and the projected day load', () => {
    let s = liveReducer(IDLE_SESSION, { kind: 'start', at: T });
    for (let i = 0; i < 600; i++) s = liveReducer(s, { kind: 'beat', at: T + i, hr: 160 });
    const ref = { rest: 60, max: 190 };
    const today = { ...lastDay(), end: T, load: { value: 8, reason: null, coverage: 1, algo: 'x' } };
    const hud = hudFor(s, T + 600, 160, ref, today);
    expect(hud.activeS).toBe(600);
    expect(hud.load).toBeGreaterThan(0);
    expect(hud.zone).toBe(3);
    expect(hud.avgHr).toBe(160);
    expect(hud.projectedDayLoad).toBeGreaterThan(8);
    expect(hudFor(s, T + 600, null, ref, null)).toMatchObject({ zone: null, projectedDayLoad: null });
    expect(hudFor(IDLE_SESSION, T, 160, ref, today)).toMatchObject({ activeS: 0, load: null, zone: 3 });
  });

  it('uses custom zone floors for the live zone and the session zones', () => {
    let s = liveReducer(IDLE_SESSION, { kind: 'start', at: T });
    for (let i = 0; i < 120; i++) s = liveReducer(s, { kind: 'beat', at: T + i, hr: 160 });
    const ref = { rest: 60, max: 190, zoneFloors: [80, 100, 120, 140, 155] as const };
    expect(hudFor(s, T + 120, 160, ref, null).zone).toBe(5);
    expect(hudFor(s, T + 120, 130, ref, null).zone).toBe(3);
    expect(hudFor(s, T + 120, 160, { rest: 60, max: 190 }, null).zone).toBe(3);
  });
});

describe('add activity screen', () => {
  it('validates and saves a manual activity', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(FIXTURE_NOW.getTime());
    const saveActivity = jest.fn(async () => 42);
    await render(withAppData(<AddActivityScreen />, 'en', { saveActivity }));
    await fireEvent.press(screen.getByTestId('activity-type-running'));
    expect(screen.getByTestId('form-type-running').props.accessibilityState).toEqual({ selected: true });
    const tz = deviceTzOffsetS(FIXTURE_NOW);
    const today = unixToIsoDate(NOW_S, tz);
    await fireEvent.changeText(screen.getByTestId('form-date'), today);
    await fireEvent.changeText(screen.getByTestId('form-start'), '08:00');
    await fireEvent.changeText(screen.getByTestId('form-end'), '07:00');
    await fireEvent.press(screen.getByTestId('form-save'));
    expect(screen.getByTestId('form-error')).toHaveTextContent(/The end must be after the start/);
    expect(saveActivity).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByTestId('form-date'), '2026-11-20');
    await fireEvent.changeText(screen.getByTestId('form-end'), '09:00');
    await fireEvent.changeText(screen.getByTestId('form-note'), 'long ride');
    await fireEvent.press(screen.getByTestId('form-type-cycling'));
    await fireEvent.press(screen.getByTestId('form-save'));
    const start = Date.UTC(2026, 10, 20, 8, 0) / 1000 - tz;
    await waitFor(() =>
      expect(saveActivity).toHaveBeenCalledWith({ source: 'manual', detectedStart: null, type: 'cycling', start, end: start + 3600, paused: [], note: 'long ride' }),
    );
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/activity/details', params: { id: '42' } });
    jest.restoreAllMocks();
  });

  it('offers the recent activity types as a quick pick and opens the form for them', async () => {
    const rows = [
      activity({ id: 1, type: 'running', start: 100 }),
      activity({ id: 2, type: 'yoga', start: 300 }),
      activity({ id: 3, type: 'running', start: 400 }),
      activity({ id: 4, type: 'padel', start: 500, deletedAt: 9 }),
    ];
    await render(withAppData(<AddActivityScreen />, 'en', { activities: rows }));
    expect(screen.getByTestId('activity-recent-running')).toBeTruthy();
    expect(screen.getByTestId('activity-recent-yoga')).toBeTruthy();
    expect(screen.queryByTestId('activity-recent-padel')).toBeNull();
    expect(screen.getByTestId('activity-type-hiking')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('activity-search'), 'run');
    expect(screen.queryByTestId('activity-recent')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('activity-search'), '');
    await fireEvent.press(screen.getByTestId('activity-recent-yoga'));
    expect(screen.getByTestId('form-type-yoga').props.accessibilityState).toEqual({ selected: true });
    expect(screen.getByTestId('add-form-type')).toHaveTextContent('Yoga');
  });

  it('says where recent activities come from when there are none', async () => {
    await render(withAppData(<AddActivityScreen />, 'en', { activities: [] }));
    expect(screen.getByTestId('activity-recent-none')).toHaveTextContent(/show up here/);
  });

  it('shows the reason when saving fails', async () => {
    const saveActivity = jest.fn(async () => null);
    await render(withAppData(<AddActivityScreen />, 'en', { saveActivity, notice: { key: 'activity.error.noBand' } }));
    await fireEvent.press(screen.getByTestId('activity-type-yoga'));
    await fireEvent.press(screen.getByTestId('form-save'));
    expect(await screen.findByTestId('form-failed')).toHaveTextContent(/Pair a band/);
    expect(router.replace).not.toHaveBeenCalled();
  });
});

describe('activity details, edit and delete with undo', () => {
  it('shows the load and zones of an own activity', async () => {
    mockParams = { id: '7' };
    await render(withAppData(<ActivityDetailsScreen />, 'en', { activities: [activity({ note: 'hills' })] }));
    expect(screen.getByTestId('detail-load')).toHaveTextContent(/30/);
    expect(screen.getByTestId('detail-note')).toHaveTextContent('hills');
    expect(screen.queryByTestId('detail-no-load')).toBeNull();
    expect(screen.getByTestId('detail-calories-value')).toHaveTextContent(/No value|profile/i);
  });

  it('shows the calorie estimate of an activity when the profile is complete', async () => {
    mockParams = { id: '7' };
    await render(
      withAppData(<ActivityDetailsScreen />, 'en', {
        activities: [activity()],
        profile: { birthYear: 1990, maxHeartRate: null },
        userData: { ...defaultUserData(), onboardingDone: true, weightKg: 70, heightCm: 178, sex: 'male' },
      }),
    );
    expect(screen.getByTestId('detail-calories-value')).toHaveTextContent(/\d+ kcal/);
  });

  it('explains a missing load instead of showing a number', async () => {
    mockParams = { id: '7' };
    const empty = activity({ metrics: { activeS: 1800, load: null, loadReason: 'no-data', zoneSeconds: [0, 0, 0, 0, 0, 0], avgHr: null, maxHr: null, hrSeconds: 0, activeMinutes: null } });
    await render(withAppData(<ActivityDetailsScreen />, 'en', { activities: [empty] }));
    expect(screen.getByTestId('detail-load')).toHaveTextContent(/No data/);
    expect(screen.getByTestId('detail-no-load')).toHaveTextContent(/no heart rate/);
  });

  it('edits an own activity in place', async () => {
    mockParams = { id: '7' };
    const saveActivity = jest.fn(async () => 7);
    const row = activity({ source: 'live', paused: [{ start: activity().start + 60, end: activity().start + 120 }] });
    await render(withAppData(<EditActivityScreen />, 'en', { activities: [row], saveActivity }));
    await fireEvent.press(screen.getByTestId('edit-type-row'));
    await fireEvent.press(screen.getByTestId('form-type-running'));
    await fireEvent.changeText(screen.getByTestId('form-note'), 'felt good');
    await fireEvent.press(screen.getByTestId('edit-save'));
    await waitFor(() =>
      expect(saveActivity).toHaveBeenCalledWith(
        expect.objectContaining({ source: 'live', detectedStart: null, type: 'running', note: 'felt good', paused: row.paused, start: row.start, end: row.end }),
        7,
      ),
    );
    expect(router.back).toHaveBeenCalled();
  });

  it('stores an edit of a detected workout as an override', async () => {
    const day = dayWithWorkout();
    const index = day.workouts.findIndex((w) => w.source === 'auto');
    const workout = day.workouts[index];
    mockParams = { day: day.day, index: String(index) };
    const saveActivity = jest.fn(async () => 3);
    await render(withAppData(<EditActivityScreen />, 'en', { saveActivity }));
    expect(screen.getByTestId('edit-detected-note')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('edit-type-row'));
    await fireEvent.press(screen.getByTestId('form-type-football'));
    await fireEvent.press(screen.getByTestId('edit-save'));
    await waitFor(() =>
      expect(saveActivity).toHaveBeenCalledWith(expect.objectContaining({ source: 'auto', detectedStart: workout?.start, type: 'football' }), undefined),
    );
  });

  it('deletes an own activity and offers undo on the Load screen', async () => {
    mockParams = { id: '7' };
    const deleteActivity = jest.fn(async () => true);
    await render(withAppData(<ActivityDetailsScreen />, 'en', { activities: [activity()], deleteActivity }));
    await fireEvent.press(screen.getByTestId('detail-delete'));
    await waitFor(() => expect(deleteActivity).toHaveBeenCalledWith({ kind: 'activity', id: 7 }));
    expect(router.back).toHaveBeenCalled();

    const undoDelete = jest.fn(async () => undefined);
    await render(withAppData(<LoadScreen />, 'en', { activities: [activity({ deletedAt: 1 })], pendingDelete: { id: 7, until: Date.now() + 4000 }, undoDelete }));
    expect(screen.getByTestId('undo-bar')).toHaveTextContent(/Activity deleted/);
    expect(screen.queryByTestId('entry-a:7')).toBeNull();
    await fireEvent.press(screen.getByTestId('undo-bar-action'));
    expect(undoDelete).toHaveBeenCalled();
  });

  it('deletes a detected workout by storing the deletion', async () => {
    const day = dayWithWorkout();
    const index = day.workouts.findIndex((w) => w.source === 'auto');
    mockParams = { day: day.day, index: String(index) };
    const deleteActivity = jest.fn(async () => true);
    await render(withAppData(<EditActivityScreen />, 'en', { deleteActivity }));
    await fireEvent.press(screen.getByTestId('edit-delete'));
    await waitFor(() => expect(deleteActivity).toHaveBeenCalledWith({ kind: 'detected', workout: day.workouts[index] }));
  });

  it('shows the undo bar on a details screen whose activity was just deleted', async () => {
    mockParams = { id: '7' };
    await render(withAppData(<ActivityDetailsScreen />, 'en', { activities: [activity({ deletedAt: 1 })], pendingDelete: { id: 7, until: Date.now() + 4000 } }));
    expect(within(screen.getByTestId('activity-deleted')).getByTestId('undo-bar')).toHaveTextContent(/Activity deleted/);
  });

  it('lists own activities with their load on the Load screen', async () => {
    await render(withAppData(<LoadScreen />, 'en', { activities: [activity()] }));
    expect(screen.getByTestId('entry-a:7-load')).toHaveTextContent('30');
    expect(screen.getByTestId('entry-a:7').props.accessibilityLabel).toMatch(/Load 30$/);
  });
});

describe('live activity screen', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('runs, pauses and saves a live session with its pauses', async () => {
    let nowMs = FIXTURE_NOW.getTime();
    jest.spyOn(Date, 'now').mockImplementation(() => nowMs);
    mockParams = { type: 'running' };
    const startLive = jest.fn(async () => undefined);
    const stopLive = jest.fn(async () => undefined);
    const saveActivity = jest.fn(async () => 55);
    const base = { profile: { birthYear: null, maxHeartRate: 200 }, startLive, stopLive, saveActivity };
    const view = await render(withAppData(<LiveActivityScreen />, 'en', { ...base, live: { active: true, heartRate: null, lastRrMs: null, updatedAt: null } }));
    await fireEvent.press(screen.getByTestId('live-begin'));
    await waitFor(() => expect(startLive).toHaveBeenCalled());
    const start = Math.floor(nowMs / 1000);
    for (let i = 1; i <= 10; i++) {
      nowMs += 4000;
      await act(async () => {
        await view.rerender(withAppData(<LiveActivityScreen />, 'en', { ...base, live: { active: true, heartRate: 150, lastRrMs: 400, updatedAt: nowMs } }));
      });
    }
    expect(screen.getByTestId('live-avg')).toHaveTextContent(/150/);
    expect(screen.getByTestId('live-target')).toBeTruthy();
    expect(within(screen.getByTestId('live-target-header')).queryByText('B')).toBeNull();
    await fireEvent.press(screen.getByTestId('live-pause'));
    nowMs += 20_000;
    await fireEvent.press(screen.getByTestId('live-resume'));
    nowMs += 60_000;
    await fireEvent(screen.getByTestId('live-stop'), 'longPress');
    await waitFor(() => expect(stopLive).toHaveBeenCalled());
    await waitFor(() =>
      expect(saveActivity).toHaveBeenCalledWith({
        source: 'live',
        detectedStart: null,
        type: 'running',
        start,
        end: start + 120,
        paused: [{ start: start + 40, end: start + 60 }],
        note: null,
      }),
    );
    expect(await screen.findByTestId('live-saved')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('live-view'));
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/activity/details', params: { id: '55' } });
  });

  it('reports the projected day load while a session runs so the band can buzz at the target', async () => {
    const latest = lastDay();
    const startMs = (latest.start + 12 * 3600) * 1000;
    let nowMs = startMs;
    jest.spyOn(Date, 'now').mockImplementation(() => nowMs);
    expect(unixToIsoDate(startMs / 1000, deviceTzOffsetS(new Date(startMs)))).toBe(latest.day);
    const base = latest.load.value ?? 0;
    const open = [...days.slice(0, -1), { ...latest, end: startMs / 1000 }];
    mockParams = { type: 'running' };
    const reportLiveLoad = jest.fn();
    const props = { days: open, profile: { birthYear: null, maxHeartRate: 190 }, reportLiveLoad };
    const view = await render(withAppData(<LiveActivityScreen />, 'en', { ...props, live: { active: true, heartRate: null, lastRrMs: null, updatedAt: null } }));
    expect(reportLiveLoad).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('live-begin'));
    await waitFor(() => expect(reportLiveLoad).toHaveBeenCalledWith(Math.round(base * 10) / 10));
    for (let i = 1; i <= 70; i++) {
      nowMs += 1000;
      await act(async () => {
        await view.rerender(withAppData(<LiveActivityScreen />, 'en', { ...props, live: { active: true, heartRate: 175, lastRrMs: 340, updatedAt: nowMs } }));
      });
    }
    const values = reportLiveLoad.mock.calls.map((call: unknown[]) => call[0]);
    const last = values[values.length - 1];
    expect(typeof last).toBe('number');
    expect(last as number).toBeGreaterThan(base);
    expect(Number.isInteger(Math.round((last as number) * 10))).toBe(true);
    expect(values.every((v) => typeof v === 'number' && v >= Math.round(base * 10) / 10)).toBe(true);
    const calls = reportLiveLoad.mock.calls.length;
    await fireEvent(screen.getByTestId('live-stop'), 'longPress');
    nowMs += 1000;
    await act(async () => {
      await view.rerender(withAppData(<LiveActivityScreen />, 'en', { ...props, live: { active: true, heartRate: 180, lastRrMs: 330, updatedAt: nowMs } }));
    });
    expect(reportLiveLoad.mock.calls.length).toBe(calls);
  }, 30_000);

  it('shows progress toward the load target when today has a Load', async () => {
    const latest = lastDay();
    jest.spyOn(Date, 'now').mockReturnValue(latest.end * 1000);
    await render(withAppData(<LiveActivityScreen />, 'en', { profile: { birthYear: null, maxHeartRate: 200 } }));
    const isToday = latest.day === unixToIsoDate(latest.end, deviceTzOffsetS(new Date(latest.end * 1000))) && latest.load.value !== null;
    if (isToday && latest.load.value !== null) expect(screen.getByTestId('live-target-value')).toHaveTextContent(new RegExp(`\\b${toDisplayLoad(latest.load.value)}\\b`));
    else expect(screen.getByTestId('live-target')).toBeTruthy();
  });
});
