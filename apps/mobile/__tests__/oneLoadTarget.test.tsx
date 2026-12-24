import type { DayRecord } from '@openhoop/core';
import { render, screen } from '@testing-library/react-native';
import type { ReactElement, ReactNode } from 'react';
import { Platform } from 'react-native';
import { itemAt } from '@openhoop/protocol/guards';

import { NO_FEELING_LOGS } from '@/data/feelingFirst';
import { createFixtureDays } from '@/data/fixtureSource';
import { aimAt, loadBandAt } from '@/data/loadDerived';
import { defaultUserData } from '@/data/userData';
import { widgetFileOf } from '@/data/widgetFile';
import { displayLoadRange } from '@/lib/loadDisplay';

import { FIXTURE_NOW, withAppData } from './support/appData';

let mockParams: Record<string, string> = {};

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), setParams: jest.fn(), canGoBack: () => true, dismissTo: jest.fn() },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: () => undefined,
  useNavigation: () => ({ addListener: () => () => undefined, isFocused: () => true, canGoBack: () => false }),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
  Redirect: () => null,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('react-native-android-widget', () => ({ requestPinWidget: jest.fn(async () => true) }));

import HomeScreen from '@/app/(tabs)/index';
import LiveActivityScreen from '@/app/activity/live';
import BriefScreen from '@/app/brief';
import WidgetsScreen from '@/app/home/widgets';
import ReadinessScreen from '@/app/readiness/index';

const fixture = createFixtureDays(FIXTURE_NOW);
const index = fixture.length - 1;
const NOW_S = Math.floor(FIXTURE_NOW.getTime() / 1000);
const LOAD = 9;
const userData = { ...defaultUserData(), onboardingDone: true };
const cycle = { periods: [], symptoms: [], pregnancy: null };

function daysAt(readiness: number, at: number = index): DayRecord[] {
  return fixture.map((d, i) => (i === at ? { ...d, readinessCalibrating: false, readiness: { ...d.readiness, value: readiness, reason: null }, load: { ...d.load, value: LOAD, reason: null } } : d));
}

async function show(node: ReactElement, days: readonly DayRecord[]): Promise<void> {
  await render(withAppData(node, 'en', { days: [...days], userData }, NOW_S));
}

beforeEach(() => {
  mockParams = {};
  jest.spyOn(Date, 'now').mockReturnValue(FIXTURE_NOW.getTime());
  jest.replaceProperty(Platform, 'OS', 'android');
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe.each([80, 20])('one Load target at readiness %d', (readiness) => {
  const days = daysAt(readiness);
  const latest = itemAt(days, index);
  const aim = aimAt(days, index, NO_FEELING_LOGS);
  const usual = loadBandAt(days, index);
  if (aim === null || usual === null) throw new Error('the fixture has no load target');
  const target = displayLoadRange(aim.low, aim.high);
  const range = `${target.low}–${target.high}`;

  it('differs from the usual range, so the two cannot be mixed up', () => {
    expect(target).not.toEqual(displayLoadRange(usual.low, usual.high));
  });

  it('is the target of the ring on Today', async () => {
    await show(<HomeScreen />, days);
    expect(screen.getByTestId('ring-load').props.accessibilityLabel).toContain(`target ${target.low} to ${target.high}`);
  });

  it('is the Load pill of the morning brief', async () => {
    mockParams = { slot: 'morning' };
    await show(<BriefScreen />, days);
    expect(screen.getByTestId('pill-readiness')).toHaveTextContent(`Load ${range}`);
  });

  it('is the target of the evening review, which judges the day by it', async () => {
    mockParams = { slot: 'evening' };
    await show(<BriefScreen />, days);
    expect(screen.getByTestId('behaviour-load')).toHaveTextContent(new RegExp(`target (is|of) ${range}`));
    expect(screen.getByTestId('behaviour-load-mark')).toHaveTextContent(LOAD < aim.low ? 'below target' : LOAD > aim.high ? '! above target' : '✓ on target');
  });

  it('is the target while recording', async () => {
    mockParams = { type: 'running' };
    jest.spyOn(Date, 'now').mockReturnValue((latest.start + 12 * 3600) * 1000);
    await show(<LiveActivityScreen />, days);
    expect(screen.getByTestId('live-target-value')).toBeTruthy();
    expect(screen.getByTestId('live-target')).toHaveTextContent(range, { exact: false });
  });

  it('is the target while recording before today has a Load', async () => {
    mockParams = { type: 'running' };
    jest.spyOn(Date, 'now').mockReturnValue((latest.start + 60 * 3600) * 1000);
    await show(<LiveActivityScreen />, days);
    expect(screen.getByTestId('live-target-none')).toHaveTextContent(`target is ${target.low} to ${target.high}`, { exact: false });
  });

  it('is the target on the home-screen widget and in its preview', async () => {
    const file = widgetFileOf({ days, userData, cycle, language: 'en', syncedAt: NOW_S });
    if (file.kind !== 'values' || file.loadTarget === null) throw new Error('expected a target');
    expect(displayLoadRange(file.loadTarget.low, file.loadTarget.high)).toEqual(target);
    await show(<WidgetsScreen />, days);
    expect(screen.getByTestId('widget-preview-OpenHoopDay')).toHaveTextContent(`of ${range}`, { exact: false });
  });

  it('is the target on Readiness', async () => {
    await show(<ReadinessScreen />, days);
    expect(screen.getByTestId('card-load-target-range')).toHaveTextContent(range);
  });

  it('is that of the viewed day on a past Readiness', async () => {
    const at = index - 20;
    const past = daysAt(readiness, at);
    const pastAim = aimAt(past, at, NO_FEELING_LOGS);
    if (pastAim === null) throw new Error('the fixture has no load target');
    const shown = displayLoadRange(pastAim.low, pastAim.high);
    mockParams = { day: itemAt(past, at).day, range: 'day' };
    await show(<ReadinessScreen />, past);
    expect(screen.getByTestId('card-load-target-range')).toHaveTextContent(`${shown.low}–${shown.high}`);
  });
});

it('the widget keeps the exact range, so rounding never moves the shown target', () => {
  for (let readiness = 0; readiness <= 100; readiness += 10) {
    for (let at = index - 25; at <= index; at++) {
      const days = daysAt(readiness, at).slice(0, at + 1);
      const aim = aimAt(days, at, NO_FEELING_LOGS);
      const file = widgetFileOf({ days, userData, cycle, language: 'en', syncedAt: null });
      if (aim === null || file.kind !== 'values' || file.loadTarget === null) continue;
      expect(displayLoadRange(file.loadTarget.low, file.loadTarget.high)).toEqual(displayLoadRange(aim.low, aim.high));
    }
  }
});
