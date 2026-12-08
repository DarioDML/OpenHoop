import type { ActivityRow } from '@openhoop/core';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import { chartBucketS, detectedMergeInput, madeFromParts, mergeCandidates, mergedSources, mergePreview, mergeTarget, mergeTargetStart, routeWithin } from '@/data/activities';
import { createFixtureDays } from '@/data/fixtureSource';
import type { RoutePoint } from '@/data/route';
import { zoneRangeLabels } from '@/ui/activity/ZoneRows';
import { elapsedTicks } from '@/ui/health/HeartRateChart';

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

import ActivityDetailsScreen from '@/app/activity/details';
import MergeActivitiesScreen from '@/app/activity/merge';

const days = createFixtureDays(FIXTURE_NOW);
const LAT = 51.05;
const LON = 3.72;
const M_PER_DEG = 111_195;

function activity(over: Partial<ActivityRow> = {}): ActivityRow {
  const day = days[days.length - 1];
  const start = (day?.start ?? 0) + 3600;
  return {
    id: 7,
    deviceId: 1,
    source: 'live',
    detectedStart: null,
    type: 'running',
    start,
    end: start + 2530,
    paused: [],
    note: null,
    deletedAt: null,
    metrics: { activeS: 2530, load: 11.2, loadReason: null, zoneSeconds: [0, 180, 495, 965, 760, 130], avgHr: 148, maxHr: 176, hrSeconds: 2530, activeMinutes: null },
    createdAt: 1,
    updatedAt: 1,
    ...over,
  };
}

function routeLine(count: number, stepM: number): RoutePoint[] {
  return Array.from({ length: count }, (_, i) => ({ tMs: 1_000_000 + i * 20_000, lat: LAT + (i * stepM) / M_PER_DEG, lon: LON, altM: null, accuracyM: 5, segment: 0 }));
}

beforeEach(() => {
  mockParams = { id: '7' };
  jest.clearAllMocks();
});

describe('details helpers', () => {
  it('picks round elapsed ticks and keeps the end apart', () => {
    expect(elapsedTicks(2530)).toEqual([0, 600, 1200, 1800, 2530]);
    expect(elapsedTicks(1800)).toEqual([0, 600, 1200, 1800]);
    expect(elapsedTicks(300)).toEqual([0, 60, 120, 180, 240, 300]);
    expect(elapsedTicks(0)).toEqual([0]);
    expect(elapsedTicks(20 * 3600).length).toBeLessThanOrEqual(6);
  });

  it('asks for about 150 heart-rate points per session, never finer than 5 s', () => {
    expect(chartBucketS(2530)).toBe(17);
    expect(chartBucketS(300)).toBe(5);
  });

  it('labels zones by heart-rate reserve, or in bpm for custom zones', () => {
    expect(zoneRangeLabels(null, 190)).toEqual({ basis: 'hrr', labels: ['40–60%', '60–70%', '70–80%', '80–90%', '90–100%'] });
    expect(zoneRangeLabels([100, 120, 140, 160, 180], 195)).toEqual({ basis: 'custom', labels: ['100–119', '120–139', '140–159', '160–179', '180–195'] });
    expect(zoneRangeLabels([100, 120, 140, 160, 200], 190).labels[4]).toBe('≥200');
  });
});

describe('activity details', () => {
  it('leads with the Load ring and the duration, and lists the zones with their ranges', async () => {
    await render(withAppData(<ActivityDetailsScreen />, 'en', { activities: [activity()] }));
    expect(screen.getByTestId('detail-load')).toHaveTextContent(/53/);
    expect(screen.getByTestId('detail-duration')).toHaveTextContent('42:10');
    expect(screen.getByTestId('detail-kind')).toHaveTextContent('Recorded live');
    expect(screen.getByTestId('detail-zones-5')).toHaveTextContent(/Z5 90–100%/);
    expect(screen.getByTestId('detail-zones-5')).toHaveTextContent(/02:10/);
    expect(screen.getByTestId('detail-zones')).toHaveTextContent(/% HR reserve/);
  });

  it('draws the stored heart rate over the session with an elapsed-time axis', async () => {
    const entry = activity();
    const points = Array.from({ length: 150 }, (_, i) => ({ t: entry.start + i * 17, hr: 120 + (i % 30) }));
    const heartRateBetween = jest.fn(async () => points);
    await render(withAppData(<ActivityDetailsScreen />, 'en', { activities: [entry], heartRateBetween }));
    expect(heartRateBetween).toHaveBeenCalledWith(entry.start, entry.end, 17);
    expect(await screen.findByTestId('detail-hr-chart')).toBeTruthy();
    await fireEvent(screen.getByTestId('detail-hr-chart').children[0] as never, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 160 } } });
    expect(screen.getByTestId('detail-hr-chart-axis')).toHaveTextContent(/00:00.*10:00.*20:00.*30:00.*42:10/);
  });

  it('shows the heart-rate recovery of the workout with the 2 minutes after the stop', async () => {
    const entry = activity();
    const last = days[days.length - 1];
    if (last === undefined) throw new Error('fixture');
    const withEvent = [...days.slice(0, -1), { ...last, hrRecovery: { algo: 'hrr.post-effort@1', events: [{ stopT: entry.end, peakHr: 172, hrr60: 28, hrr120: 41 }] } }];
    const after = Array.from({ length: 13 }, (_, i) => ({ t: entry.end + i * 10, hr: 172 - i * 3.4 }));
    const heartRateBetween = jest.fn(async (from: number) => (from === entry.end ? after : []));
    await render(withAppData(<ActivityDetailsScreen />, 'en', { activities: [entry], days: withEvent, heartRateBetween }));
    const card = screen.getByTestId('detail-hrr');
    expect(screen.getByTestId('detail-hrr-after1')).toHaveTextContent(/28\s*bpm/);
    expect(screen.getByTestId('detail-hrr-after1')).toHaveTextContent(/172 to 144/);
    expect(screen.getByTestId('detail-hrr-after2')).toHaveTextContent(/172 to 131/);
    expect(screen.getByTestId('detail-hrr-note')).toHaveTextContent('Measured after you stopped at 42:10 and stood still. Your average after hard efforts is 28 bpm in the first minute.');
    expect(heartRateBetween).toHaveBeenCalledWith(entry.end, entry.end + 125, 10);
    expect(await within(card).findByTestId('detail-hrr-chart')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('detail-hrr-name'));
    expect(screen.getByTestId('detail-hrr-sheet-this')).toHaveTextContent(/^This run/);
  });

  it('says why a hard workout has no recovery reading', async () => {
    await render(withAppData(<ActivityDetailsScreen />, 'en', { activities: [activity()] }));
    expect(within(screen.getByTestId('detail-hrr')).getByText('No reading for this run')).toBeTruthy();
    expect(within(screen.getByTestId('detail-hrr')).getByText("The run was hard enough, but OpenHoop found no still stop of 2 minutes with a clear heart-rate reading right after it, so the drop can't be measured.")).toBeTruthy();
    await fireEvent.press(screen.getByTestId('detail-hrr-name'));
    expect(screen.getByTestId('detail-hrr-sheet-this')).toHaveTextContent(/No still stop of 2 minutes with a clear heart-rate reading followed it\./);
    expect(within(screen.getByTestId('detail-hrr')).getByText('Stand or sit still for 2 minutes when you finish. The reading then shows here and on Load.')).toBeTruthy();
    await render(withAppData(<ActivityDetailsScreen />, 'en', { activities: [activity({ metrics: { ...activity().metrics, zoneSeconds: [600, 1_900, 30, 0, 0, 0] } })] }));
    expect(screen.queryByTestId('detail-hrr')).toBeNull();
  });

  it('says when no heart rate is stored for the session', async () => {
    await render(withAppData(<ActivityDetailsScreen />, 'en', { activities: [activity()] }));
    expect(await screen.findByText('No heart rate is stored for this time.')).toBeTruthy();
  });

  it('shows the distance tile only when the activity has a route, in the chosen units', async () => {
    const routeFor = jest.fn(async () => routeLine(301, 10));
    const settings = { language: 'en' as const, dataSource: 'demo' as const, ownerSince: null, units: 'imperial' as const };
    await render(withAppData(<ActivityDetailsScreen />, 'en', { activities: [activity()], routeFor, settings }));
    expect(await screen.findByTestId('detail-distance')).toHaveTextContent(/1\.86\s*mi/);
    expect(routeFor).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('route-distance')).toHaveTextContent(/1\.86\s*mi/);
    expect(screen.getByTestId('route-splits')).toHaveTextContent(/1 mi/);
  });

  it('has no distance tile without a route', async () => {
    await render(withAppData(<ActivityDetailsScreen />, 'en', { activities: [activity()] }));
    await screen.findByTestId('detail-no-route');
    expect(screen.queryByTestId('detail-distance')).toBeNull();
  });

  it('shows custom zone ranges in bpm', async () => {
    await render(
      withAppData(<ActivityDetailsScreen />, 'en', {
        activities: [activity()],
        profile: { birthYear: null, maxHeartRate: 195, zoneMode: 'custom', zoneFloors: [100, 120, 140, 160, 180] },
      }),
    );
    expect(screen.getByTestId('detail-zones-3')).toHaveTextContent(/Z3 140–159/);
    expect(screen.getByTestId('detail-zones')).toHaveTextContent(/bpm, your own zones/);
  });

  it('opens edit and share from the buttons at the bottom', async () => {
    await render(withAppData(<ActivityDetailsScreen />, 'en', { activities: [activity()] }));
    await fireEvent.press(screen.getByTestId('detail-share'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/activity/share', params: { id: '7' } });
    await fireEvent.press(screen.getByTestId('detail-edit'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/activity/edit', params: { id: '7' } });
  });

  it('keeps the detected chip and has no Load ring for a detected workout', async () => {
    const withWorkout = days.find((d) => d.workouts.some((w) => w.source === 'auto'));
    const index = withWorkout?.workouts.findIndex((w) => w.source === 'auto') ?? 0;
    mockParams = { day: withWorkout?.day ?? '', index: String(index) };
    await render(withAppData(<ActivityDetailsScreen />));
    expect(screen.getByTestId('detail-kind')).toHaveTextContent('Detected automatically');
    expect(screen.queryByTestId('detail-load')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('detail-zones')).toBeTruthy());
  });

  it('says why a workout was detected', async () => {
    const withWorkout = days.find((d) => d.workouts.some((w) => w.source === 'auto'));
    if (withWorkout === undefined) throw new Error('fixture has no detected workout');
    const index = withWorkout.workouts.findIndex((w) => w.source === 'auto');
    const workout = withWorkout.workouts[index];
    if (workout === undefined) throw new Error('fixture');
    const tagged = days.map((d) => (d === withWorkout ? { ...d, workouts: d.workouts.map((w, i) => (i === index ? { ...w, trigger: 'hr+cadence' as const } : w)) } : d));
    mockParams = { day: withWorkout.day, index: String(index) };
    const view = await render(withAppData(<ActivityDetailsScreen />, 'en', { days: tagged }));
    expect(screen.getByTestId('detail-trigger')).toHaveTextContent(/Why this was detected/);
    expect(screen.getByTestId('detail-trigger')).toHaveTextContent(/brisk step rate/);
    const edited = activity({ id: 9, source: 'auto', detectedStart: workout.start, start: workout.start, end: workout.end });
    mockParams = { id: '9' };
    await view.rerender(withAppData(<ActivityDetailsScreen />, 'nl', { days: tagged, activities: [edited] }));
    expect(screen.getByTestId('detail-trigger')).toHaveTextContent(/stevig stappentempo/);
  });

  it('shows no detection reason for a logged activity, and says when an older workout has none', async () => {
    const view = await render(withAppData(<ActivityDetailsScreen />, 'en', { activities: [activity()] }));
    expect(screen.queryByTestId('detail-trigger')).toBeNull();
    const withWorkout = days.find((d) => d.workouts.some((w) => w.source === 'auto'));
    const index = withWorkout?.workouts.findIndex((w) => w.source === 'auto') ?? 0;
    const untagged = days.map((d) => (d === withWorkout ? { ...d, workouts: d.workouts.map((w) => ({ ...w, trigger: undefined })) } : d));
    mockParams = { day: withWorkout?.day ?? '', index: String(index) };
    await view.rerender(withAppData(<ActivityDetailsScreen />, 'en', { days: untagged }));
    expect(screen.getByTestId('detail-trigger')).toHaveTextContent(/Not recorded for older workouts/);
  });

  it('does not call a confirmed workout possible', async () => {
    const withWorkout = days.find((d) => d.workouts.some((w) => w.source === 'auto'));
    if (withWorkout === undefined) throw new Error('fixture');
    const index = withWorkout.workouts.findIndex((w) => w.source === 'auto');
    const workout = withWorkout.workouts[index];
    if (workout === undefined) throw new Error('fixture');
    const tagged = days.map((d) => (d === withWorkout ? { ...d, workouts: d.workouts.map((w, i) => (i === index ? { ...w, trigger: 'hr' as const, possible: true } : w)) } : d));
    mockParams = { day: withWorkout.day, index: String(index) };
    const view = await render(withAppData(<ActivityDetailsScreen />, 'en', { days: tagged }));
    expect(screen.getByTestId('detail-trigger')).toHaveTextContent(/marked as possible/);
    mockParams = { id: '12' };
    await view.rerender(withAppData(<ActivityDetailsScreen />, 'en', { days: tagged, activities: [activity({ id: 12, source: 'auto', detectedStart: workout.start, start: workout.start, end: workout.end })] }));
    expect(screen.getByTestId('detail-trigger')).toHaveTextContent(/little movement/);
    expect(screen.getByTestId('detail-trigger')).not.toHaveTextContent(/possible/);
  });

  it('shows Dutch zone headings', async () => {
    await render(withAppData(<ActivityDetailsScreen />, 'nl', { activities: [activity()] }));
    expect(screen.getByTestId('detail-zones')).toHaveTextContent(/% hartslagreserve/);
  });
});

describe('activity merge', () => {
  const last = days[days.length - 1];
  if (last === undefined) throw new Error('fixture');
  const plainDays = [...days.slice(0, -1), { ...last, workouts: [] }];
  const first = activity({ id: 7, source: 'manual' });
  const second = activity({ id: 8, source: 'manual', type: 'cycling', start: first.end + 600, end: first.end + 1800 });

  it('finds the activities of the same and the next day that fit within 24 hours', () => {
    const far = activity({ id: 9, source: 'manual', start: first.start - 2 * 86_400, end: first.start - 2 * 86_400 + 1200 });
    const keys = mergeCandidates(plainDays, [first, second, far], { key: 'a:7', start: first.start, end: first.end }).map((c) => c.key);
    expect(keys).toEqual(['a:8']);
    expect(mergedSources([{ ...first, deletedAt: 5, mergedInto: 20 }, second], 20).map((r) => r.id)).toEqual([7]);
    expect(mergedSources([first], null)).toEqual([]);
  });

  it('turns a detected workout into a merge target and an input stored for the merge', () => {
    const workout = { start: 1_000, end: 2_800, zoneSeconds: [0, 0, 0, 0, 0, 0], avgHr: 120, maxHr: 140, source: 'auto' as const, label: null, kind: 'running' as const };
    expect(mergeTarget({ id: null, detectedStart: 1_000 }, [workout])).toEqual({ kind: 'detected', workout });
    expect(mergeTarget({ id: null, detectedStart: 5 }, [workout])).toBeNull();
    expect(mergeTarget({ id: 3, detectedStart: null }, [])).toEqual({ kind: 'activity', id: 3 });
    expect(detectedMergeInput(1, workout)).toEqual({ deviceId: 1, source: 'auto', detectedStart: 1_000, type: 'running', start: 1_000, end: 2_800, paused: [], note: null });
    expect(mergeTargetStart({ kind: 'detected', workout }, [])).toBe(1_000);
    expect(mergeTargetStart({ kind: 'activity', id: 8 }, [second])).toBe(second.start);
    expect(mergeTargetStart({ kind: 'activity', id: 99 }, [second])).toBeNull();
  });

  it('opens the merge screen from an activity that has a neighbour', async () => {
    await render(withAppData(<ActivityDetailsScreen />, 'en', { days: plainDays, activities: [first, second] }));
    await fireEvent.press(screen.getByTestId('detail-merge-open'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/activity/merge', params: { id: '7' } });
  });

  it('picks activities, previews the merge with the gap as a pause and opens the merged one', async () => {
    const mergeEntries = jest.fn(async () => ({ ok: true as const, id: 30 }));
    await render(withAppData(<MergeActivitiesScreen />, 'en', { days: plainDays, activities: [first, second], mergeEntries }));
    expect(screen.getByText('1 selected')).toBeTruthy();
    expect(screen.getByTestId('merge-confirm').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.queryByTestId('merge-preview')).toBeNull();
    await fireEvent.press(screen.getByTestId('merge-pick-a:8'));
    expect(screen.getByText('2 selected')).toBeTruthy();
    expect(screen.getByTestId('merge-pick-a:8').props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId('merge-preview-summary')).toHaveTextContent(/in total\. The 10 min between them, .* count as a pause\. One activity, one Load\./);
    expect(screen.getByTestId('merge-preview-title')).toHaveTextContent(/^Running, /);
    expect(screen.getByTestId('merge-confirm')).toHaveTextContent('Merge 2 activities');
    await fireEvent.press(screen.getByTestId('merge-confirm'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith({ pathname: '/activity/details', params: { id: '30', merged: '2' } }));
    expect(mergeEntries).toHaveBeenCalledWith(
      [
        { kind: 'activity', id: 7 },
        { kind: 'activity', id: 8 },
      ],
      undefined,
    );
  });

  it('merges under the type picked for the merged activity', async () => {
    const mergeEntries = jest.fn(async () => ({ ok: true as const, id: 30 }));
    await render(withAppData(<MergeActivitiesScreen />, 'en', { days: plainDays, activities: [first, second], mergeEntries }));
    await fireEvent.press(screen.getByTestId('merge-pick-a:8'));
    await fireEvent.press(screen.getByTestId('merge-type'));
    await fireEvent.press(screen.getByTestId('merge-type-cycling'));
    expect(screen.getByTestId('merge-preview-title')).toHaveTextContent(/^Cycling, /);
    await fireEvent.press(screen.getByTestId('merge-confirm'));
    await waitFor(() => expect(mergeEntries).toHaveBeenCalledWith(expect.any(Array), 'cycling'));
  });

  it('says why a merge was refused', async () => {
    const mergeEntries = jest.fn(async () => ({ ok: false as const, problem: 'too-long' as const }));
    await render(withAppData(<MergeActivitiesScreen />, 'nl', { days: plainDays, activities: [first, second], mergeEntries }));
    await fireEvent.press(screen.getByTestId('merge-pick-a:8'));
    await fireEvent.press(screen.getByTestId('merge-confirm'));
    expect(await screen.findByTestId('merge-problem')).toHaveTextContent('Samen zouden deze langer dan 24 uur duren.');
  });

  it('shows what a merged activity was made from, offers Undo right after and splits it', async () => {
    const merged = activity({ id: 30, source: 'manual', end: second.end });
    const splitMerged = jest.fn(async () => true);
    mockParams = { id: '30', merged: '2' };
    await render(withAppData(<ActivityDetailsScreen />, 'en', { days: plainDays, activities: [merged, { ...first, deletedAt: 5, mergedInto: 30 }, { ...second, deletedAt: 5, mergedInto: 30 }], splitMerged }));
    expect(screen.getByTestId('detail-merged-chip')).toHaveTextContent('Merged from 2');
    expect(screen.getByTestId('detail-merged')).toHaveTextContent(/Made from/);
    expect(screen.getByTestId('detail-merged')).toHaveTextContent(/Part 1 · Running/);
    expect(screen.getByTestId('detail-merged')).toHaveTextContent(/Pause · 10 min, left out of moving time/);
    expect(screen.getByTestId('detail-merged')).toHaveTextContent(/Part 2 · Cycling/);
    expect(screen.getByTestId('detail-unmerge')).toHaveTextContent('Split back into 2 activities');
    expect(screen.queryByTestId('detail-merge-open')).toBeNull();
    expect(screen.getByTestId('detail-merged-snackbar')).toHaveTextContent(/2 activities merged into one/);
    await fireEvent.press(screen.getByTestId('detail-merged-snackbar-action'));
    await waitFor(() => expect(splitMerged).toHaveBeenCalledWith(30));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith({ pathname: '/activity/details', params: { id: '7' } }));
  });

  it('builds the merge preview and the made-from list from the spans alone', () => {
    const a = { start: first.start, end: first.end, type: 'running' as const };
    const b = { start: second.start, end: second.end, type: 'cycling' as const };
    expect(mergePreview([a])).toBeNull();
    expect(mergePreview([a, b])).toEqual({ start: first.start, end: second.end, gaps: [{ start: first.end, end: second.start }], type: 'running' });
    const parts = madeFromParts([second, first]);
    expect(parts.map((p) => p.kind)).toEqual(['part', 'pause', 'part']);
    expect(routeWithin(routeLine(5, 10), 1_000, 1_040).map((p) => p.tMs)).toEqual([1_000_000, 1_020_000, 1_040_000]);
  });
});
