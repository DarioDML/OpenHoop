import type { SyncDiagnostics } from '@openhoop/core';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactNode } from 'react';

import BandDiagnosticsScreen from '@/app/band/diagnostics';
import ReadingsScreen from '@/app/band/readings';
import StatesScreen from '@/app/band/states';
import DeveloperScreen from '@/app/you/developer';
import { runSelfTest } from '@/selftest/runSelfTest';

import { fixtureAppData, withAppData } from './support/appData';

const mockWindow = { width: 412, height: 915, scale: 3, fontScale: 1 };
const mockParams: { part?: string } = {};

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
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
  delete mockParams.part;
  jest.mocked(router.push).mockClear();
});

function openPart(part: string): void {
  mockParams.part = part;
}

describe('Band diagnostics', () => {
  it('shows the console log newest first and the sync diagnostics', async () => {
    const consoleLines = jest.fn(async () => [
      { t: NOW_S - 60, text: '30, 11: SUPERVISOR: SOC report: 42.90' },
      { t: NOW_S - 120, text: '30, 12: WEAR: moving' },
    ]);
    const syncDiagnostics = async () => ({ unknownFrames: 3, missingRecords: 7, skippedParts: null, clockOffsetS: -2, readPage: 120, writePage: 180, trimPage: 40 });
    openPart('console');
    const view = await render(withAppData(<BandDiagnosticsScreen />, 'en', { consoleLines, syncDiagnostics }));
    await waitFor(() => expect(screen.getByTestId('console-line-0')).toBeTruthy());
    expect(within(screen.getByTestId('console-line-0')).getByText('30, 11: SUPERVISOR: SOC report: 42.90')).toBeTruthy();
    expect(within(screen.getByTestId('console-line-1')).getByText('30, 12: WEAR: moving')).toBeTruthy();
    expect(screen.queryByTestId('console-empty')).toBeNull();
    expect(consoleLines).toHaveBeenCalledWith(expect.any(Number));
    await view.unmount();
    openPart('sync');
    await render(withAppData(<BandDiagnosticsScreen />, 'en', { consoleLines, syncDiagnostics }));
    await waitFor(() => expect(within(screen.getByTestId('sync-unknown-frames')).getByText('3')).toBeTruthy());
    expect(within(screen.getByTestId('sync-missing-records')).getByText('7')).toBeTruthy();
    expect(within(screen.getByTestId('sync-skipped-parts')).getByText('0')).toBeTruthy();
    expect(within(screen.getByTestId('sync-clock-offset')).getByText('-2 s')).toBeTruthy();
    expect(within(screen.getByTestId('sync-read-page')).getByText('120')).toBeTruthy();
    expect(within(screen.getByTestId('sync-write-page')).getByText('180')).toBeTruthy();
    expect(within(screen.getByTestId('sync-trim-page')).getByText('40')).toBeTruthy();
  });

  it.each([
    ['en', 'Ambient temperature', 'Battery cell temperature', '25.0 °C', '33.4 °C'],
    ['nl', 'Omgevingstemperatuur', 'Temperatuur batterijcel', '25,0 °C', '33,4 °C'],
  ] as const)('tells the two battery temperatures apart (%s)', async (language, ambient, cell, ambientValue, cellValue) => {
    const base = fixtureAppData().device;
    const boot = { lastBootAt: null, bootCount: null, rebootReason: null, signalProcessingVersion: null };
    const device = { ...base, band: { wear: null, charging: null, boot, battery: null, batteryTemps: { ambientC: 25, cellC: 33.4, at: NOW_S - 600 } } };
    await render(withAppData(<ReadingsScreen />, language, { device }));
    expect(within(screen.getByTestId('battery-temp-ambient')).getByText(ambient)).toBeTruthy();
    expect(within(screen.getByTestId('battery-temp-ambient')).getByText(ambientValue)).toBeTruthy();
    expect(within(screen.getByTestId('battery-temp-cell')).getByText(cell)).toBeTruthy();
    expect(within(screen.getByTestId('battery-temp-cell')).getByText(cellValue)).toBeTruthy();
    expect(screen.getByTestId('battery-temp-read')).toBeTruthy();
  });

  it('says the console log and sync diagnostics are empty before a sync', async () => {
    openPart('console');
    const view = await render(withAppData(<BandDiagnosticsScreen />));
    expect(await screen.findByTestId('console-empty')).toBeTruthy();
    await view.unmount();
    openPart('sync');
    await render(withAppData(<BandDiagnosticsScreen />));
    await screen.findByTestId('sync-empty');
    expect(screen.getByTestId('sync-empty')).toBeTruthy();
    expect(within(screen.getByTestId('sync-unknown-frames')).getByText('Not known yet')).toBeTruthy();
    expect(within(screen.getByTestId('sync-trim-page')).getByText('Not known yet')).toBeTruthy();
  });

  it('keeps the versions, current state, restarts and developer tools from the Developer screen', async () => {
    const base = fixtureAppData();
    const band = { wear: null, charging: null, boot: { lastBootAt: NOW_S - 18_000, bootCount: 31, rebootReason: 0x1001, signalProcessingVersion: '12.0.6' }, battery: null, batteryTemps: null };
    const updateSettings = jest.fn(async () => undefined);
    openPart('restarts');
    let view = await render(withAppData(<BandDiagnosticsScreen />, 'en', { device: { ...base.device, band }, updateSettings }));
    expect(within(screen.getByTestId('algo-readiness')).getByText('readiness.own-range@1')).toBeTruthy();
    expect(screen.getByTestId('version-decoder')).toBeTruthy();
    expect(within(screen.getByTestId('version-app')).getByText('1.2.3')).toBeTruthy();
    expect(within(screen.getByTestId('band-info-restarts')).getByText('31')).toBeTruthy();
    expect(within(screen.getByTestId('band-info-reason')).getByText('0x1001')).toBeTruthy();
    expect(screen.queryByTestId('band-info-signal')).toBeNull();
    expect(within(screen.getByTestId('version-signal')).getByText('12.0.6')).toBeTruthy();
    expect(screen.getAllByText('12.0.6')).toHaveLength(1);
    await view.unmount();
    openPart('connection');
    view = await render(withAppData(<BandDiagnosticsScreen />, 'en', { device: { ...base.device, band } }));
    expect(within(screen.getByTestId('state-days')).getByText(String(base.days.length))).toBeTruthy();
    await view.unmount();
    delete mockParams.part;
    view = await render(withAppData(<BandDiagnosticsScreen />));
    expect(screen.getByTestId('diagnostics-level').props.accessibilityLabel).toMatch(/^Raw\. /);
    await view.unmount();
    await render(withAppData(<DeveloperScreen />, 'en', { updateSettings }));
    await fireEvent.press(screen.getByRole('tab', { name: 'Real band' }));
    expect(updateSettings).toHaveBeenCalledWith({ dataSource: 'band' });
  });
  it('says why restart facts and versions are missing instead of Unknown', async () => {
    const base = fixtureAppData();
    const unpaired = { ...base.device, name: null, model: null, firmware: null, lastSyncAt: null, band: null };
    openPart('restarts');
    const view = await render(withAppData(<BandDiagnosticsScreen />, 'en', { device: unpaired, days: [] }));
    for (const id of ['band-info-restarts', 'band-info-last', 'band-info-reason', 'version-firmware', 'version-signal']) {
      expect(within(screen.getByTestId(id)).getByText('Pair a band to see this')).toBeTruthy();
    }
    expect(screen.queryByText('Unknown')).toBeNull();
    await view.unmount();

    const band = { wear: null, charging: null, boot: { lastBootAt: null, bootCount: null, rebootReason: null, signalProcessingVersion: null }, battery: null, batteryTemps: null };
    await render(withAppData(<BandDiagnosticsScreen />, 'en', { device: { ...base.device, band } }));
    for (const id of ['band-info-restarts', 'band-info-last', 'band-info-reason', 'version-signal']) {
      expect(within(screen.getByTestId(id)).getByText('The band has not sent this yet')).toBeTruthy();
    }
    expect(screen.queryByText('Unknown')).toBeNull();
  });

  it('shows a loading state, not the empty text, while the sync diagnostics are read', async () => {
    let finish: (value: SyncDiagnostics) => void = () => undefined;
    const syncDiagnostics = () =>
      new Promise<SyncDiagnostics>((resolve) => {
        finish = resolve;
      });
    openPart('sync');
    await render(withAppData(<BandDiagnosticsScreen />, 'en', { syncDiagnostics }));
    expect(screen.getByTestId('sync-loading')).toBeTruthy();
    expect(screen.queryByTestId('sync-empty')).toBeNull();
    expect(screen.queryByText('Not known yet')).toBeNull();
    finish({ unknownFrames: null, missingRecords: null, skippedParts: null, clockOffsetS: null, readPage: null, writePage: null, trimPage: null });
    expect(await screen.findByTestId('sync-empty')).toBeTruthy();
    expect(screen.queryByTestId('sync-loading')).toBeNull();
  });

  it('says the diagnostics could not be read when the read fails', async () => {
    const syncDiagnostics = () => Promise.reject(new Error('store closed'));
    openPart('sync');
    await render(withAppData(<BandDiagnosticsScreen />, 'en', { syncDiagnostics }));
    expect(await screen.findByText("Couldn't read the diagnostics")).toBeTruthy();
    expect(screen.queryByTestId('sync-empty')).toBeNull();
    expect(screen.queryByText('Not known yet')).toBeNull();
  });

  it('gives a reason instead of Unknown when the lock state is not known', async () => {
    const base = fixtureAppData();
    const unpaired = { ...base.device, name: null, model: null, firmware: null, lastSyncAt: null, band: null, lockState: 'unknown' as const };
    openPart('connection');
    await render(withAppData(<BandDiagnosticsScreen />, 'en', { device: unpaired, days: [] }));
    expect(within(screen.getByTestId('state-lock')).getByText('Pair a band to see this')).toBeTruthy();
    expect(screen.queryByText('Unknown')).toBeNull();
  });

  it('shows the band lock flag, certificate time left and backlog from the last probe', async () => {
    const base = fixtureAppData();
    const device = { ...base.device, lockState: 'locked' as const, lockDetail: { helloSupported: true, helloLocked: true, certRemainingS: 0 }, backlogPages: 24_729 };
    openPart('connection');
    await render(withAppData(<BandDiagnosticsScreen />, 'en', { device }));
    expect(within(screen.getByTestId('lock-hello')).getByText('Locked')).toBeTruthy();
    expect(within(screen.getByTestId('lock-cert')).getByText('Expired (0 s)')).toBeTruthy();
    expect(within(screen.getByTestId('lock-backlog')).getByText('24729 pages')).toBeTruthy();
  });

  it('shows an unlocked band with its certificate time left in days', async () => {
    const base = fixtureAppData();
    const device = { ...base.device, lockState: 'open' as const, lockDetail: { helloSupported: true, helloLocked: false, certRemainingS: 3_888_000 } };
    openPart('connection');
    await render(withAppData(<BandDiagnosticsScreen />, 'en', { device }));
    expect(within(screen.getByTestId('lock-hello')).getByText('Unlocked')).toBeTruthy();
    expect(within(screen.getByTestId('lock-cert')).getByText('45 d (3888000 s)')).toBeTruthy();
  });

  it('says the firmware does not report the lock flag or certificate when it rejects GET_HELLO rev 3', async () => {
    const base = fixtureAppData();
    const device = { ...base.device, lockState: 'open' as const, lockDetail: { helloSupported: false, helloLocked: null, certRemainingS: null } };
    openPart('connection');
    await render(withAppData(<BandDiagnosticsScreen />, 'en', { device }));
    expect(within(screen.getByTestId('lock-hello')).getByText('This firmware does not report it')).toBeTruthy();
    expect(within(screen.getByTestId('lock-cert')).getByText('This firmware does not report it')).toBeTruthy();
    expect(within(screen.getByTestId('lock-hello')).queryByText('The band has not sent this yet')).toBeNull();
  });

  it.each([
    ['en', 'Not initialised', /cannot tell whether it is locked/],
    ['nl', 'Niet geïnitialiseerd', /weet dus niet of hij vergrendeld is/],
  ] as const)('says the lock state is not initialised, never locked, unlocked or expired (%s)', async (language, label, body) => {
    const base = fixtureAppData();
    const device = { ...base.device, lockState: 'no-data' as const, lockDetail: { helloSupported: true, helloLocked: null, lockUninitialized: true, certRemainingS: 0 } };
    openPart('connection');
    await render(withAppData(<BandDiagnosticsScreen />, language, { device }));
    expect(within(screen.getByTestId('lock-hello')).getByText(label)).toBeTruthy();
    expect(within(screen.getByTestId('lock-hello')).getByText(body)).toBeTruthy();
    expect(within(screen.getByTestId('lock-cert')).getByText(label)).toBeTruthy();
  });

  it('shows what the band reported about itself at the last connection', async () => {
    const base = fixtureAppData();
    const hello = { at: NOW_S - 120, onWrist: true, charging: false, hrBroadcast: true, sigprocVersion: '12.0.6', pcbaId: 7 };
    await render(withAppData(<ReadingsScreen />, 'en', { device: { ...base.device, hello } }));
    const value = (id: string) => within(screen.getByTestId(id));
    expect(value('hello-wrist').getByText('On your wrist')).toBeTruthy();
    expect(value('hello-charging').getByText('Not charging')).toBeTruthy();
    expect(value('hello-broadcast').getByText('On')).toBeTruthy();
    expect(value('hello-sigproc').getByText('12.0.6')).toBeTruthy();
    expect(value('hello-pcba').getByText('7')).toBeTruthy();
    expect(screen.getByTestId('hello-read')).toHaveTextContent('Read 2 min ago');
  });

  it('says that the band left its circuit board number empty instead of showing 0', async () => {
    const base = fixtureAppData();
    const hello = { at: NOW_S, onWrist: true, charging: false, hrBroadcast: true, sigprocVersion: '12.0.6', pcbaId: 0 };
    await render(withAppData(<ReadingsScreen />, 'en', { device: { ...base.device, hello } }));
    expect(within(screen.getByTestId('hello-pcba')).getByText('Empty')).toBeTruthy();
    expect(within(screen.getByTestId('hello-pcba')).queryByText('0')).toBeNull();
  });

  it('gives the reason when the band reported nothing about itself', async () => {
    const base = fixtureAppData();
    const hello = { at: NOW_S, onWrist: null, charging: null, hrBroadcast: null, sigprocVersion: null, pcbaId: null };
    await render(withAppData(<ReadingsScreen />, 'en', { device: { ...base.device, hello } }));
    expect(within(screen.getByTestId('hello-wrist')).getByText('This firmware does not report it')).toBeTruthy();
    await screen.unmount();
    await render(withAppData(<ReadingsScreen />, 'en', { device: base.device }));
    expect(within(screen.getByTestId('hello-wrist')).getByText('Known at the next connection')).toBeTruthy();
    expect(screen.queryByTestId('hello-read')).toBeNull();
  });

  it('explains the lock rows instead of Unknown before a probe', async () => {
    const base = fixtureAppData();
    const device = { ...base.device, lockDetail: null };
    openPart('connection');
    await render(withAppData(<BandDiagnosticsScreen />, 'en', { device }));
    expect(within(screen.getByTestId('lock-hello')).getByText('The band has not sent this yet')).toBeTruthy();
    expect(screen.queryByText('Unknown')).toBeNull();
  });

  it('runs the phone self-test and shows every system state example', async () => {
    openPart('selftest');
    const view = await render(withAppData(<BandDiagnosticsScreen />));
    expect(screen.getAllByText('Phone self-test').length).toBeGreaterThan(0);
    await fireEvent.press(screen.getByTestId('selftest-run'));
    expect(runSelfTest).toHaveBeenCalled();
    await view.unmount();
    await render(withAppData(<StatesScreen />));
    expect(screen.getAllByText('Example')).toHaveLength(11);
    await fireEvent.press(within(screen.getByTestId('state-example-dataAtRisk')).getByText('Sync now'));
    expect(router.push).toHaveBeenCalledWith('/band');
  });

  it('lists the parts without a part, and opens each one', async () => {
    await render(withAppData(<BandDiagnosticsScreen />));
    for (const part of ['connection', 'sync', 'console', 'restarts', 'selftest']) {
      await fireEvent.press(screen.getByTestId(`diagnostics-part-${part}`));
      expect(router.push).toHaveBeenCalledWith({ pathname: '/band/diagnostics', params: { part } });
    }
    await fireEvent.press(screen.getByTestId('diagnostics-readings'));
    expect(router.push).toHaveBeenCalledWith('/band/readings');
    expect(screen.queryByTestId('console-log')).toBeNull();
  });

  it('shows the list of parts for a part it does not know', async () => {
    openPart('nothing');
    await render(withAppData(<BandDiagnosticsScreen />));
    expect(screen.getByTestId('diagnostics-part-console')).toBeTruthy();
  });
  it('holds at 360 dp with font scale 1.3 in Dutch with no data yet', async () => {
    Object.assign(mockWindow, { width: 360, height: 780, fontScale: 1.3 });
    openPart('console');
    const view = await render(withAppData(<BandDiagnosticsScreen />, 'nl', { days: [] }));
    expect(await screen.findByText('Nog geen consoleregels bewaard. De band stuurt ze tijdens een synchronisatie.')).toBeTruthy();
    await view.unmount();
    delete mockParams.part;
    await render(withAppData(<BandDiagnosticsScreen />, 'nl', { days: [] }));
    expect(screen.getByText('Zelftest van de telefoon')).toBeTruthy();
    expect(screen.getByText('Verbinding en vergrendeling')).toBeTruthy();
  });
});
