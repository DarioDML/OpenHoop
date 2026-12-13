import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { strToU8 } from 'fflate';
import type { ReactNode } from 'react';

import ImportExportScreen from '@/app/you/data';
import { applySettingsPlan, settingsNowOf, type ApplyHost } from '@/data/settingsFile/apply';
import { buildSettingsFile, parseSettingsFile, planSettings, type BandFacts, type SettingsNow } from '@/data/settingsFile/file';
import { pickVendorFiles } from '@/data/vendorExport/pickFiles';

import { fixtureAppData, withAppData } from './support/appData';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  useSegments: () => [],
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/data/vendorExport/pickFiles', () => ({ pickVendorFiles: jest.fn() }));

const BAND: BandFacts = { name: null, model: 'MG', ownerSince: '2026-01-02', readAt: null, settings: { enable_sig12: '1' } };

function here(): SettingsNow {
  return settingsNowOf(fixtureAppData());
}

function changed(): SettingsNow {
  const now = here();
  return { ...now, units: 'imperial', autoSets: true, highRate: true, userData: { ...now.userData, stepsGoal: 12_345, cuffLog: !now.userData.cuffLog } };
}

function picked(now: SettingsNow, band: BandFacts | null = null): void {
  const bytes = strToU8(buildSettingsFile(now, band, { at: new Date(), appVersion: '9.9.9' }));
  jest.mocked(pickVendorFiles).mockResolvedValue({ picked: true, files: [{ name: 'settings.json', bytes }], rejected: [] });
}

async function choose(): Promise<void> {
  await fireEvent.press(screen.getByTestId('import-choose'));
  await waitFor(() => expect(screen.getByTestId('settings-file')).toBeTruthy());
}

describe('settings on the export part of the page', () => {
  it('adds them to an export only when asked', async () => {
    const exportData = jest.fn(async () => undefined);
    await render(withAppData(<ImportExportScreen />, 'en', { exportData }));
    await fireEvent.press(screen.getByTestId('export-csv'));
    await waitFor(() => expect(exportData).toHaveBeenLastCalledWith('csv'));
    await waitFor(() => expect(screen.getByTestId('export-csv').props.accessibilityState.disabled).toBe(false));
    await fireEvent(screen.getByTestId('export-with-settings'), 'valueChange', true);
    await fireEvent.press(screen.getByTestId('export-csv'));
    await waitFor(() => expect(exportData).toHaveBeenLastCalledWith('csv', { withSettings: true }));
  });

  it('shares them on their own', async () => {
    const exportSettings = jest.fn(async () => undefined);
    await render(withAppData(<ImportExportScreen />, 'en', { exportSettings }));
    await fireEvent.press(screen.getByTestId('export-settings'));
    await waitFor(() => expect(exportSettings).toHaveBeenCalledTimes(1));
  });
});

describe('settings on the import part of the page', () => {
  it('shows what changes and applies nothing until asked', async () => {
    picked(changed());
    const applySettingsFile = jest.fn(async () => true);
    await render(withAppData(<ImportExportScreen />, 'en', { applySettingsFile }));
    await choose();
    expect(screen.getByTestId('settings-file-goals')).toHaveTextContent(/1 change/);
    expect(screen.getByTestId('settings-file-training')).toHaveTextContent(/2 changes/);
    expect(screen.queryByTestId('settings-file-profile')).toBeNull();
    expect(applySettingsFile).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('settings-file-use'));
    await waitFor(() => expect(screen.getByTestId('settings-file-done')).toBeTruthy());
    expect(applySettingsFile).toHaveBeenCalledTimes(1);
  });

  it('leaves everything alone on request', async () => {
    picked(changed());
    await render(withAppData(<ImportExportScreen />));
    await choose();
    await fireEvent.press(screen.getByTestId('settings-file-leave'));
    expect(screen.queryByTestId('settings-file')).toBeNull();
  });

  it('says so when a setting could not be saved', async () => {
    picked(changed());
    await render(withAppData(<ImportExportScreen />, 'en', { applySettingsFile: () => Promise.resolve(false) }));
    await choose();
    await fireEvent.press(screen.getByTestId('settings-file-use'));
    await waitFor(() => expect(screen.getByTestId('settings-file-failed')).toBeTruthy());
  });

  it('has nothing to apply when all is the same', async () => {
    picked(here());
    await render(withAppData(<ImportExportScreen />));
    await choose();
    expect(screen.getByTestId('settings-file-same')).toBeTruthy();
    expect(screen.queryByTestId('settings-file-use')).toBeNull();
  });

  it('compares the band in the file with the band in use and never offers to write', async () => {
    const base = fixtureAppData();
    const configSnapshot = JSON.stringify({ version: 1, source: 'band', readAt: 1_780_000_000, flags: [{ key: 'enable_sig12', valueText: '2', valueHex: '' }], config: [] });
    const settings = { ...base.settings, dataSource: 'band' as const, ownerSince: '2026-01-02' };
    picked({ ...here() }, BAND);
    await render(withAppData(<ImportExportScreen />, 'en', { settings, device: { ...base.device, configSnapshot } }));
    await choose();
    expect(screen.getByText('enable_sig12: 1 in the file, 2 on your band')).toBeTruthy();
    expect(screen.queryByTestId('settings-file-start')).toBeNull();
    expect(screen.queryByTestId('settings-file-use')).toBeNull();
  });

  it('offers the start date to a phone without a band', async () => {
    const settings = { ...fixtureAppData().settings, dataSource: 'band' as const, ownerSince: null };
    picked(here(), BAND);
    await render(withAppData(<ImportExportScreen />, 'en', { settings }));
    await choose();
    expect(screen.getByTestId('settings-file-start')).toBeTruthy();
    expect(screen.getByTestId('settings-file-use')).toBeTruthy();
  });
});

describe('applying a plan', () => {
  function host(over: Partial<ApplyHost> = {}): ApplyHost {
    return {
      updateSettings: jest.fn(async () => undefined),
      updateProfile: jest.fn(async () => undefined),
      updateUserData: jest.fn(async () => true),
      saveAlarm: jest.fn(async () => undefined),
      saveEcgWrist: jest.fn(async () => undefined),
      setHighRate: jest.fn(async () => true),
      setAutoSets: jest.fn(async () => true),
      setAlgoChoice: jest.fn(async () => true),
      ...over,
    };
  }

  function plan(): ReturnType<typeof planSettings> {
    const file = parseSettingsFile(buildSettingsFile(changed(), null, { at: new Date(), appVersion: '9.9.9' }), new Date());
    if (file === null) throw new Error('the file was not read');
    return planSettings(file, here());
  }

  it('touches only what differs', async () => {
    const on = host();
    expect(await applySettingsPlan(on, plan())).toBe(true);
    expect(on.updateSettings).toHaveBeenCalledWith({ units: 'imperial' });
    expect(on.updateUserData).toHaveBeenCalledWith({ stepsGoal: 12_345, cuffLog: changed().userData.cuffLog });
    expect(on.setAutoSets).toHaveBeenCalledWith(true);
    for (const untouched of [on.updateProfile, on.saveAlarm, on.saveEcgWrist, on.setAlgoChoice]) expect(untouched).not.toHaveBeenCalled();
  });

  it('reports a failed step', async () => {
    expect(await applySettingsPlan(host({ updateUserData: async () => false }), plan())).toBe(false);
  });
});
