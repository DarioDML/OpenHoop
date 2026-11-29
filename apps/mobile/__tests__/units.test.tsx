import type { BodyMeasurement, CycleData } from '@openhoop/core';
import { render, screen, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { createFixtureDays, createFixtureSettings } from '@/data/fixtureSource';
import type { Units } from '@/data/types';
import { defaultUserData } from '@/data/userData';
import { DashboardGrid } from '@/ui/daily/cards';

import { FIXTURE_NOW, withAppData } from './support/appData';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import BodyCompositionScreen from '@/app/health/body-composition';
import MetricsScreen from '@/app/health/metrics';
import PregnancyScreen from '@/app/health/pregnancy';
import VitalsScreen from '@/app/health/vitals';

const days = createFixtureDays(FIXTURE_NOW);
const PREGNANT: CycleData = { periods: [], symptoms: [], pregnancy: { dueDay: '2027-03-01', createdAt: 1 } };
const userData = { ...defaultUserData(), onboardingDone: true, heightCm: 180, dashboardTiles: ['skinTemp' as const, 'hrv' as const] };
const weighIn: BodyMeasurement = { id: 1, day: '2026-11-24', weightKg: 80, bodyFatPct: null, createdAt: 1, source: 'manual', origin: null };

function settings(units: Units) {
  return { ...createFixtureSettings('en', FIXTURE_NOW), units };
}

beforeEach(() => {
  jest.spyOn(Date, 'now').mockReturnValue(FIXTURE_NOW.getTime());
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('imperial units everywhere a temperature or weight appears', () => {
  it('shows the Home skin temperature tile in °F', async () => {
    await render(withAppData(<DashboardGrid days={days} index={days.length - 1} />, 'en', { settings: settings('imperial'), userData }));
    const tile = screen.getByTestId('tile-skinTemp');
    expect(tile).toHaveTextContent(/9\d[.,]\d\s*°F/);
    expect(tile).not.toHaveTextContent(/°C/);
  });

  it('keeps the Home skin temperature tile in °C for metric', async () => {
    await render(withAppData(<DashboardGrid days={days} index={days.length - 1} />, 'en', { settings: settings('metric'), userData }));
    expect(screen.getByTestId('tile-skinTemp')).toHaveTextContent(/3\d[.,]\d\s*°C/);
  });

  it('shows the metric list temperature and weight in °F and lb', async () => {
    await render(withAppData(<MetricsScreen />, 'en', { settings: settings('imperial'), userData, bodyMeasurements: [weighIn] }));
    expect(screen.getByTestId('metric-temp')).toHaveTextContent(/9\d[.,]\d °F/);
    expect(screen.getByTestId('metric-tempDeviation')).toHaveTextContent(/[+−-]?\d[.,]\d °F/);
    expect(screen.getByTestId('metric-weight')).toHaveTextContent(/176.4 lb/);
    for (const id of ['metric-temp', 'metric-tempDeviation', 'metric-weight']) expect(screen.getByTestId(id)).not.toHaveTextContent(/°C|kg/);
  });

  it('shows pregnancy temperature trends in °F', async () => {
    await render(withAppData(<PregnancyScreen />, 'en', { settings: settings('imperial'), cycle: PREGNANT }));
    expect(screen.getByTestId('pregnancy-latest-skinTemp')).toHaveTextContent(/9\d[.,]\d °F/);
    expect(screen.getByTestId('pregnancy-trend-skinTemp')).not.toHaveTextContent(/°C/);
  });

  it('shows Body in lb and Vitals in °F', async () => {
    const view = await render(withAppData(<BodyCompositionScreen />, 'en', { settings: settings('imperial'), userData, bodyMeasurements: [weighIn] }));
    expect(within(screen.getByTestId('body-latest')).getByText(/176.4/)).toBeTruthy();
    expect(screen.queryAllByText(/\bkg\b/)).toEqual([]);
    view.unmount();
    await render(withAppData(<VitalsScreen />, 'en', { settings: settings('imperial') }));
    expect(screen.getByTestId('vital-temp')).toHaveTextContent(/°F/);
    expect(screen.getByTestId('vital-temp')).not.toHaveTextContent(/°C/);
  });
});
