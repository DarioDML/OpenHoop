import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { CANDIDATE_ALGO } from '@openhoop/analytics';

import { NO_FEELING_LOGS } from '@/data/feelingFirst';
import { createFixtureDays } from '@/data/fixtureSource';
import { aimAt } from '@/data/loadDerived';
import { defaultUserData } from '@/data/userData';
import { deviceTzOffsetS, unixToIsoDate } from '@/lib/dates';
import { formatLoad } from '@/lib/loadDisplay';
import { buzzView } from '@/ui/activity/LiveParts';

import { FIXTURE_NOW, fixtureBandActions, fixtureRawStreams, withAppData } from './support/appData';
import { expectLoadOnDisplayScale, expectNoRawLoadScale, textOf, treeText } from './support/loadScale';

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

import LiveActivityScreen from '@/app/activity/live';

const fixtureDays = createFixtureDays(FIXTURE_NOW);

const liveAt = (heartRate: number, updatedAt: number) => ({ active: true, heartRate, lastRrMs: 400, updatedAt });

beforeEach(() => {
  mockParams = {};
  jest.clearAllMocks();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('buzz chip', () => {
  it('derives its state from the saved setting only', () => {
    const on = { atTarget: true, overTop: false, lastTarget: null, lastTop: null };
    expect(buzzView({ ...on, atTarget: false }, { low: 7, high: 12 }, '2026-11-25')).toBe('off');
    expect(buzzView(on, null, '2026-11-25')).toBe('noTarget');
    expect(buzzView(on, { low: 7, high: 12 }, '2026-11-25')).toBe('armed');
    expect(buzzView({ ...on, lastTarget: '2026-11-25' }, { low: 7, high: 12 }, '2026-11-25')).toBe('done');
    expect(buzzView({ ...on, lastTarget: '2026-11-24' }, { low: 7, high: 12 }, '2026-11-25')).toBe('armed');
  });
});

describe('live HUD', () => {
  it('only counts wrist motion on request and releases the stream on pause and unmount', async () => {
    mockParams = { type: 'walking' };
    const stop = jest.fn();
    const rawStreams = fixtureRawStreams();
    const watchWalking = jest.spyOn(rawStreams, 'watchWalking').mockReturnValue(stop);
    const view = await render(withAppData(<LiveActivityScreen />, 'en', { rawStreams }));
    await fireEvent.press(screen.getByTestId('live-begin'));
    expect(watchWalking).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('walking-toggle'));
    expect(watchWalking).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('walking-estimate')).toBeNull();
    const zeros = Array<number>(100).fill(0);
    const z = zeros.map((_, i) => Math.round(4096 + 700 * Math.sin(4 * Math.PI * i / 100)));
    await act(async () => {
      for (let t = 0; t < 5; t++) {
        watchWalking.mock.calls[0]?.[0]({ t, recordIndex: t, rateHz: 100, accel: [zeros, zeros, z], gyro: [zeros, zeros, zeros] });
      }
    });
    expect(screen.getByTestId('walking-estimate')).toHaveTextContent(/Estimated steps · 8$/);
    await fireEvent.press(screen.getByTestId('live-pause'));
    expect(stop).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('walking-estimate')).toHaveTextContent(/Estimated steps · 8$/);
    await fireEvent.press(screen.getByTestId('live-resume'));
    expect(watchWalking).toHaveBeenCalledTimes(2);
    await view.unmount();
    expect(stop).toHaveBeenCalledTimes(2);
  });

  it('shows the heart-rate ring, the zone strip and the recording status', async () => {
    mockParams = { type: 'running' };
    await render(withAppData(<LiveActivityScreen />, 'en', { live: liveAt(150, 1), profile: { birthYear: null, maxHeartRate: 200 } }));
    expect(screen.getByTestId('live-status')).toHaveTextContent('Ready');
    expect(screen.getByTestId('live-hr-ring')).toBeTruthy();
    expect(screen.getByTestId('live-zones-active')).toBeTruthy();
    expect(screen.getByTestId('live-zones').props.accessibilityLabel).toBe('Heart-rate zone 2');
    expect(screen.queryByTestId('live-load')).toBeNull();
    await fireEvent.press(screen.getByTestId('live-begin'));
    expect(await screen.findByTestId('live-pause')).toBeTruthy();
    expect(screen.getByTestId('live-status')).toHaveTextContent(/Recording/);
    expect(screen.getByTestId('live-load')).toBeTruthy();
    expect(screen.queryByTestId('walking-toggle')).toBeNull();
    expect(screen.getByTestId('live-calories')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('live-pause'));
    expect(screen.getByTestId('live-status')).toHaveTextContent('Paused');
  });

  it('the live screen shows the zone from the reserve', async () => {
    mockParams = { type: 'running' };
    const profile = { birthYear: 1986, maxHeartRate: null, restingHeartRate: 50 };
    await render(withAppData(<LiveActivityScreen />, 'en', { live: liveAt(150, 1), profile }));
    expect(screen.getByTestId('live-zones').props.accessibilityLabel).toBe('Heart-rate zone 3');
    const chosen = { algoChoices: { maxHr: CANDIDATE_ALGO.maxHr }, observedMaxHr: { bpm: 200, activityId: 1, at: 1 } };
    await render(withAppData(<LiveActivityScreen />, 'en', { live: liveAt(150, 1), profile, ...chosen }));
    expect(screen.getByTestId('live-zones').props.accessibilityLabel).toBe('Heart-rate zone 2');
  });

  it('estimates calories from the session heart rate once the profile is complete', async () => {
    let nowMs = FIXTURE_NOW.getTime();
    jest.spyOn(Date, 'now').mockImplementation(() => nowMs);
    mockParams = { type: 'running' };
    const base = {
      profile: { birthYear: 1990, maxHeartRate: 190 },
      userData: { ...defaultUserData(), onboardingDone: true, weightKg: 70, heightCm: 178, sex: 'male' as const },
    };
    const view = await render(withAppData(<LiveActivityScreen />, 'en', { ...base, live: liveAt(150, nowMs) }));
    await fireEvent.press(screen.getByTestId('live-begin'));
    for (let i = 1; i <= 64; i++) {
      nowMs += 1000;
      await act(async () => {
        await view.rerender(withAppData(<LiveActivityScreen />, 'en', { ...base, live: liveAt(150, nowMs) }));
      });
    }
    expect(screen.getByTestId('live-calories')).toHaveTextContent(/\d+\s*kcal/);
    expect(screen.getByTestId('live-avg')).toHaveTextContent(/150/);
  }, 30_000);

  it('says why calories are missing without a body profile', async () => {
    mockParams = { type: 'running', start: '1' };
    await render(withAppData(<LiveActivityScreen />, 'en', { live: liveAt(150, 1) }));
    expect(await screen.findByTestId('live-calories')).toHaveTextContent(/No data|Body profile/);
    expect(screen.getByTestId('live-max')).toHaveTextContent(/No heart rate yet|150/);
  });

  it('shows the saved buzz state as a plain chip', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(FIXTURE_NOW.getTime());
    mockParams = { type: 'running', start: '1' };
    const todayKey = unixToIsoDate(Math.floor(FIXTURE_NOW.getTime() / 1000), deviceTzOffsetS(FIXTURE_NOW));
    const on = { atTarget: true, overTop: false, lastTarget: null, lastTop: null };
    const view = await render(withAppData(<LiveActivityScreen />, 'en', { live: liveAt(120, 1), userData: { ...defaultUserData(), loadBuzz: on } }));
    const aim = aimAt(fixtureDays, fixtureDays.length - 1, NO_FEELING_LOGS);
    if (aim === null) throw new Error('the fixture has no load target');
    const low = formatLoad(aim.low, 'en');
    expect(await screen.findByTestId('live-buzz')).toHaveTextContent(new RegExp(`^Buzz at ${low}$`));
    await view.rerender(withAppData(<LiveActivityScreen />, 'en', { live: liveAt(120, 1), userData: { ...defaultUserData(), loadBuzz: { ...on, lastTarget: todayKey } } }));
    expect(screen.getByTestId('live-buzz')).toHaveTextContent(new RegExp(`^Buzzed at ${low} today$`));
    await view.rerender(withAppData(<LiveActivityScreen />, 'en', { live: liveAt(120, 1), userData: defaultUserData() }));
    expect(screen.queryByTestId('live-buzz')).toBeNull();
  });

  it.each(['en', 'nl'] as const)('shows every Load on the 0–100 scale in %s', async (language) => {
    const latest = fixtureDays[fixtureDays.length - 1];
    if (latest === undefined) throw new Error('fixture');
    const nowMs = (latest.start + 12 * 3600) * 1000;
    jest.spyOn(Date, 'now').mockReturnValue(nowMs);
    mockParams = { type: 'running', start: '1' };
    const userData = { ...defaultUserData(), loadBuzz: { atTarget: true, overTop: false, lastTarget: null, lastTop: null } };
    const days = [...fixtureDays.slice(0, -1), { ...latest, end: nowMs / 1000, load: { ...latest.load, value: 9.37, reason: null } }];
    await render(withAppData(<LiveActivityScreen />, language, { days, userData, live: liveAt(150, nowMs), profile: { birthYear: null, maxHeartRate: 190 } }));
    expectLoadOnDisplayScale(textOf(await screen.findByTestId('live-buzz')));
    expect(screen.getByTestId('live-target-value')).toHaveTextContent(formatLoad(9.37, language));
    expectLoadOnDisplayScale(textOf(screen.getByTestId('live-target')));
    expectNoRawLoadScale([treeText(screen.toJSON())]);
  });

  it('never buzzes the band itself while recording', async () => {
    let nowMs = FIXTURE_NOW.getTime();
    jest.spyOn(Date, 'now').mockImplementation(() => nowMs);
    mockParams = { type: 'running', start: '1' };
    const buzz = jest.fn(async () => true);
    const bandActions = { ...fixtureBandActions(), buzz };
    const userData = { ...defaultUserData(), loadBuzz: { atTarget: true, overTop: true, lastTarget: null, lastTop: null } };
    const view = await render(withAppData(<LiveActivityScreen />, 'en', { bandActions, userData, live: liveAt(170, nowMs) }));
    for (let i = 1; i <= 5; i++) {
      nowMs += 1000;
      await act(async () => {
        await view.rerender(withAppData(<LiveActivityScreen />, 'en', { bandActions, userData, live: liveAt(170, nowMs) }));
      });
    }
    expect(buzz).not.toHaveBeenCalled();
  });

  it('shows Dutch status text', async () => {
    mockParams = { type: 'running', start: '1' };
    await render(withAppData(<LiveActivityScreen />, 'nl', { live: liveAt(120, 1) }));
    expect(await screen.findByText(/Neemt op/)).toBeTruthy();
  });
});
