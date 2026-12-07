import type { ActivityRow, DayRecord, SetAsideItem } from '@openhoop/core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { createFixtureDays } from '@/data/fixtureSource';
import { setAsideEntries } from '@/data/setAside';

import { FIXTURE_NOW, withAppData, type AppDataOverrides } from './support/appData';

let mockParams: Record<string, string> = {};

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), navigate: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: () => undefined,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import { router } from 'expo-router';

import EditActivityScreen from '@/app/activity/edit';
import ActivityDetailsScreen from '@/app/activity/details';
import HeartRateScreen from '@/app/health/heart-rate';
import SleepEditScreen from '@/app/sleep/edit';
import TrainingScreen from '@/app/(tabs)/training';
import SetAsideScreen from '@/app/you/set-aside';
import { SetAsideDays } from '@/ui/plan/SetAsideDays';
import { SleepDayView } from '@/ui/sleep/SleepDayView';

const HOUR_S = 3_600;
const fixture = createFixtureDays(FIXTURE_NOW);

function lastDay(): DayRecord {
  const day = fixture[fixture.length - 1];
  if (day === undefined) throw new Error('fixture has no days');
  return day;
}

const latest = lastDay();
const rideStart = latest.start + 9 * HOUR_S;
const rideEnd = rideStart + 41 * HOUR_S;
const nightStart = latest.start - 4 * HOUR_S;
const nightEnd = nightStart + 22 * HOUR_S;

const ride: ActivityRow = {
  id: 7,
  deviceId: 1,
  source: 'manual',
  detectedStart: null,
  type: 'cycling',
  start: rideStart,
  end: rideEnd,
  paused: [],
  note: null,
  deletedAt: null,
  metrics: { activeS: 41 * HOUR_S, load: 90, loadReason: null, zoneSeconds: [0, 0, 0, 0, 0, 0], avgHr: 100, maxHr: 150, hrSeconds: 3_600, activeMinutes: null },
  createdAt: 1,
  updatedAt: 1,
};

const night = { onset: nightStart, offset: nightEnd, asleepS: 22 * HOUR_S, inBedS: 22 * HOUR_S, nap: false, source: 'detected' as const, editId: null };

const day: DayRecord = {
  ...latest,
  heartRate: { ...latest.heartRate, min: null },
  sleep: { ...latest.sleep, periods: [], asidePeriods: [night], asleepS: null },
};

const items: SetAsideItem[] = [
  { kind: 'activity', id: 7, day: day.day, start: rideStart, end: rideEnd, reason: 'too-long' },
  { kind: 'sleep', day: day.day, start: nightStart, end: nightEnd, reason: 'too-long' },
  { kind: 'heart-rate', day: day.day, field: 'min', value: 3, reason: 'heart-rate-out-of-range' },
];

const data: AppDataOverrides = { days: [...fixture.slice(0, -1), day], asideActivities: [ride], setAside: items };

beforeEach(() => {
  mockParams = {};
  jest.clearAllMocks();
});

describe('Set-aside values list', () => {
  it('lists every value with its reason and the checks with the real limits', async () => {
    await render(withAppData(<SetAsideScreen />, 'en', data));
    expect(screen.getByTestId('set-aside-count')).toHaveTextContent('3 values set aside');
    expect(screen.getByTestId('set-aside-activity-7')).toHaveTextContent(/41:00.*Longer than a day/);
    expect(screen.getByTestId(`set-aside-sleep-${nightStart}`)).toHaveTextContent(/22:00.*Longer than any night/);
    expect(screen.getByTestId(`set-aside-heart-${day.day}-min`)).toHaveTextContent(/3 bpm.*cannot beat that slowly.*Cannot be fixed by hand/);
    expect(screen.getByTestId('set-aside-checks')).toHaveTextContent(/24 hours.*20 hours.*25.*230 bpm/);
  });

  it('opens the screen that fixes a ride or a night', async () => {
    await render(withAppData(<SetAsideScreen />, 'en', data));
    await fireEvent.press(screen.getByTestId('set-aside-activity-7-fix'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/activity/details', params: { id: '7' } });
    await fireEvent.press(screen.getByTestId(`set-aside-sleep-${nightStart}-fix`));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/sleep/edit', params: { day: day.day } });
  });

  it('says so when nothing is set aside', async () => {
    await render(withAppData(<SetAsideScreen />, 'en'));
    expect(screen.getByTestId('set-aside-count')).toHaveTextContent('Nothing is set aside.');
  });

  it('sends a detected workout without a row to its own page', () => {
    const entries = setAsideEntries([{ kind: 'workout', day: day.day, start: rideStart, end: rideEnd, reason: 'too-long' }], [day], []);
    expect(entries[0]?.href).toEqual({ pathname: '/activity/details', params: { day: day.day, aside: String(rideStart) } });
  });
});

describe('a set-aside activity', () => {
  it('shows why instead of a Load, and offers to fix the end', async () => {
    mockParams = { id: '7' };
    await render(withAppData(<ActivityDetailsScreen />, 'en', data));
    expect(screen.getByTestId('detail-aside-ring')).toBeTruthy();
    expect(screen.queryByTestId('detail-load')).toBeNull();
    expect(screen.getByTestId('detail-duration')).toHaveTextContent('41:00');
    expect(screen.getByTestId('detail-aside-why')).toHaveTextContent(/lasts 41 h\..*longer than a day/);
    await fireEvent.press(screen.getByTestId('detail-aside-fix'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/activity/edit', params: { id: '7' } });
    await fireEvent.press(screen.getByTestId('detail-aside-all'));
    expect(router.push).toHaveBeenLastCalledWith('/you/set-aside');
  });

  it('can be deleted', async () => {
    mockParams = { id: '7' };
    const deleteActivity = jest.fn(async () => true);
    await render(withAppData(<ActivityDetailsScreen />, 'en', { ...data, deleteActivity }));
    await fireEvent.press(screen.getByTestId('detail-delete'));
    await waitFor(() => expect(deleteActivity).toHaveBeenCalledWith({ kind: 'activity', id: 7 }));
  });

  it('asks for the real end and saves it', async () => {
    mockParams = { id: '7' };
    const saveActivity = jest.fn(async () => 7);
    await render(withAppData(<EditActivityScreen />, 'en', { ...data, saveActivity }));
    expect(screen.getByTestId('edit-aside-hint')).toBeTruthy();
    expect(screen.getByTestId('form-end').props.value).toBe('');
    await fireEvent.changeText(screen.getByTestId('form-end'), '10:00');
    await fireEvent.press(screen.getByTestId('edit-save'));
    await waitFor(() => expect(saveActivity).toHaveBeenCalled());
    expect(saveActivity).toHaveBeenCalledWith(expect.objectContaining({ start: rideStart, end: rideStart + HOUR_S }), 7);
  });
});

describe('a set-aside value where it is shown', () => {
  it('is a row on the Training day', async () => {
    await render(withAppData(<TrainingScreen />, 'en', data));
    expect(screen.getByTestId('aside-activity-7')).toHaveTextContent(/Set aside.*Longer than a day/);
    expect(screen.getByTestId('training-hr-aside-min')).toHaveTextContent(/3 bpm/);
  });

  it('is a row on the Sleep night', async () => {
    await render(withAppData(<SleepDayView days={[day]} index={0} day={day} />, 'en', { ...data, days: [day] }));
    expect(screen.getByTestId(`aside-sleep-${nightStart}`)).toHaveTextContent(/Longer than any night/);
    expect(screen.queryByTestId('timeline-none')).toBeNull();
  });

  it('is explained on the edit sleep screen', async () => {
    mockParams = { day: day.day };
    await render(withAppData(<SleepEditScreen />, 'en', data));
    expect(screen.getByTestId('edit-aside-why')).toHaveTextContent(/No night of sleep lasts that long/);
    expect(screen.getAllByTestId('edit-aside-chips').length).toBeGreaterThan(0);
  });

  it('leaves the lowest heart rate empty and says why', async () => {
    mockParams = { day: day.day };
    await render(withAppData(<HeartRateScreen />, 'en', data));
    expect(screen.getByTestId('hr-aside-min')).toHaveTextContent(/Lowest heart rate: 3 bpm.*left out/);
  });

  it('is a day row in the week review', async () => {
    await render(withAppData(<SetAsideDays days={[day]} />, 'en', data));
    expect(screen.getByTestId(`week-aside-${day.day}`)).toHaveTextContent(/set aside/);
  });
});
