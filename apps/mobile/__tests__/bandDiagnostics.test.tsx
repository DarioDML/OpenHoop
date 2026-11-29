import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactNode } from 'react';

import BandDiagnosticsScreen from '@/app/band/diagnostics';
import { runSelfTest } from '@/selftest/runSelfTest';

import { fixtureAppData, withAppData } from './support/appData';

const mockWindow = { width: 412, height: 915, scale: 3, fontScale: 1 };

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.2.3' } } }));

jest.mock('@/selftest/runSelfTest', () => ({ runSelfTest: jest.fn(async () => []) }));

const NOW_S = Math.floor(Date.now() / 1000);

beforeEach(() => {
  Object.assign(mockWindow, { width: 412, height: 915, fontScale: 1 });
});

describe('Band diagnostics', () => {
  it('shows the console log newest first and the sync diagnostics', async () => {
    const consoleLines = jest.fn(async () => [
      { t: NOW_S - 60, text: '30, 11: SUPERVISOR: SOC report: 42.90' },
      { t: NOW_S - 120, text: '30, 12: WEAR: moving' },
    ]);
    const syncDiagnostics = async () => ({ unknownFrames: 3, clockOffsetS: -2, readPage: 120, writePage: 180, trimPage: 40 });
    await render(withAppData(<BandDiagnosticsScreen />, 'en', { consoleLines, syncDiagnostics }));
    await waitFor(() => expect(screen.getByTestId('console-line-0')).toBeTruthy());
    expect(within(screen.getByTestId('console-line-0')).getByText('30, 11: SUPERVISOR: SOC report: 42.90')).toBeTruthy();
    expect(within(screen.getByTestId('console-line-1')).getByText('30, 12: WEAR: moving')).toBeTruthy();
    expect(within(screen.getByTestId('sync-unknown-frames')).getByText('3')).toBeTruthy();
    expect(within(screen.getByTestId('sync-clock-offset')).getByText('-2 s')).toBeTruthy();
    expect(within(screen.getByTestId('sync-read-page')).getByText('120')).toBeTruthy();
    expect(within(screen.getByTestId('sync-write-page')).getByText('180')).toBeTruthy();
    expect(within(screen.getByTestId('sync-trim-page')).getByText('40')).toBeTruthy();
    expect(screen.queryByTestId('console-empty')).toBeNull();
    expect(consoleLines).toHaveBeenCalledWith(expect.any(Number));
  });

  it('says the console log and sync diagnostics are empty before a sync', async () => {
    await render(withAppData(<BandDiagnosticsScreen />));
    expect(await screen.findByTestId('console-empty')).toBeTruthy();
    expect(screen.getByTestId('sync-empty')).toBeTruthy();
    expect(within(screen.getByTestId('sync-unknown-frames')).getByText('Not known yet')).toBeTruthy();
    expect(within(screen.getByTestId('sync-trim-page')).getByText('Not known yet')).toBeTruthy();
  });

  it('keeps the versions, current state, restarts and developer tools from the Developer screen', async () => {
    const base = fixtureAppData();
    const band = { wear: null, charging: null, boot: { lastBootAt: NOW_S - 18_000, bootCount: 31, rebootReason: 0x1001, signalProcessingVersion: '12.0.6' } };
    const updateSettings = jest.fn(async () => undefined);
    await render(withAppData(<BandDiagnosticsScreen />, 'en', { device: { ...base.device, band }, updateSettings }));
    expect(within(screen.getByTestId('algo-readiness')).getByText('readiness.rec-rhr@1')).toBeTruthy();
    expect(screen.getByTestId('version-decoder')).toBeTruthy();
    expect(within(screen.getByTestId('version-app')).getByText('1.2.3')).toBeTruthy();
    expect(within(screen.getByTestId('state-days')).getByText(String(base.days.length))).toBeTruthy();
    expect(within(screen.getByTestId('band-info-restarts')).getByText('31')).toBeTruthy();
    expect(within(screen.getByTestId('band-info-reason')).getByText('0x1001')).toBeTruthy();
    expect(within(screen.getByTestId('band-info-signal')).getByText('12.0.6')).toBeTruthy();
    expect(within(screen.getByTestId('diagnostics-level')).getByLabelText(/^Level D/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('tab', { name: 'Real band' }));
    expect(updateSettings).toHaveBeenCalledWith({ dataSource: 'band' });
  });

  it('runs the phone self-test and shows every system state example', async () => {
    await render(withAppData(<BandDiagnosticsScreen />));
    expect(screen.getByText('Phone self-test')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('selftest-run'));
    expect(runSelfTest).toHaveBeenCalled();
    expect(screen.getAllByText('Example')).toHaveLength(11);
    await fireEvent.press(within(screen.getByTestId('state-example-dataAtRisk')).getByText('Sync now'));
    expect(router.push).toHaveBeenCalledWith('/band');
  });

  it('holds at 360 dp with font scale 1.3 in Dutch with no data yet', async () => {
    Object.assign(mockWindow, { width: 360, height: 780, fontScale: 1.3 });
    await render(withAppData(<BandDiagnosticsScreen />, 'nl', { days: [] }));
    expect(await screen.findByText('Nog geen consoleregels bewaard. De band stuurt ze tijdens een synchronisatie.')).toBeTruthy();
    expect(screen.getByText('Zelftest van de telefoon')).toBeTruthy();
  });
});
