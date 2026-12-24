import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { createFixtureDevice } from '@/data/fixtureSource';
import type { AppData, DeviceStatus } from '@/data/types';

import { fixtureBandActions, withAppData } from './support/appData';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import BandClockScreen from '@/app/band/clock';
import BandRenameScreen from '@/app/band/rename';

const NOW_S = Math.floor(Date.now() / 1000);

function appData(overrides: Partial<AppData> = {}, device: Partial<DeviceStatus> = {}): Partial<AppData> {
  return { device: { ...createFixtureDevice(new Date()), name: 'MG', bandName: { name: 'Band A', at: NOW_S }, ...device }, ...overrides };
}

const diagnostics = (clockOffsetS: number | null) => async () => ({ unknownFrames: null, missingRecords: null, skippedParts: null, clockOffsetS, readPage: null, writePage: null, trimPage: null });

describe('Band clock screen', () => {
  it('shows a small offset as fine and sets the clock on request', async () => {
    const syncClock = jest.fn(async () => true);
    await render(withAppData(<BandClockScreen />, 'en', appData({ bandActions: { ...fixtureBandActions(), syncClock }, syncDiagnostics: diagnostics(40) }, { lastSyncAt: NOW_S - 600 })));
    await waitFor(() => expect(screen.getByTestId('band-clock-offset')).toHaveTextContent('+40 s'));
    expect(screen.getByTestId('band-clock-word')).toHaveTextContent('ahead');
    expect(screen.getByTestId('band-clock-text')).toHaveTextContent('The band is 40 s ahead of this phone. That is fine: readings still land in the right minute.');
    expect(screen.getByTestId('band-clock-phone')).toBeTruthy();
    expect(screen.getByTestId('band-clock-band')).toBeTruthy();
    expect(screen.getByTestId('band-clock-last')).toHaveTextContent('Not set from this phone yet');
    expect(screen.queryByTestId('band-clock-chip')).toBeNull();
    await fireEvent.press(screen.getByTestId('band-clock-sync'));
    expect(syncClock).toHaveBeenCalledTimes(1);
  });

  it('says when the last try to set it did not work', async () => {
    const clockSync = { at: NOW_S - 60, outcome: 'failed' as const, beforeS: 40, afterS: 40 };
    await render(withAppData(<BandClockScreen />, 'en', appData({}, { clockSync, lastSyncAt: NOW_S - 600 })));
    expect(screen.getByTestId('band-clock-chip')).toHaveTextContent('Did not work');
    expect(screen.getByTestId('band-clock-text')).toHaveTextContent(/did not go through/);
    expect(screen.getByTestId('band-clock-what')).toHaveTextContent('The band did not take the time. Afterwards it still read 40 s off.');
  });

  it('warns when the band is far off', async () => {
    await render(withAppData(<BandClockScreen />, 'en', appData({ syncDiagnostics: diagnostics(-370) }, { lastSyncAt: NOW_S - 600 })));
    await waitFor(() => expect(screen.getByTestId('band-clock-offset')).toHaveTextContent('−6 min 10 s'));
    expect(screen.getByTestId('band-clock-word')).toHaveTextContent('behind');
    expect(screen.getByTestId('band-clock-text')).toHaveTextContent(/start about that much too early/);
  });

  it('shows the last result after a set that worked', async () => {
    const clockSync = { at: NOW_S - 120, outcome: 'set' as const, beforeS: 40, afterS: 0 };
    await render(withAppData(<BandClockScreen />, 'en', appData({}, { clockSync, lastSyncAt: NOW_S - 600 })));
    expect(screen.getByTestId('band-clock-chip')).toHaveTextContent('Worked');
    expect(screen.getByTestId('band-clock-what')).toHaveTextContent('The band took the time. It was 40 s off before.');
    expect(screen.getByTestId('band-clock-text')).toHaveTextContent('The band and this phone show the same time.');
  });

  it('says so when there is no reading yet, in Dutch', async () => {
    await render(withAppData(<BandClockScreen />, 'nl', appData({ syncDiagnostics: diagnostics(null) }, { lastSyncAt: null })));
    expect(screen.getByTestId('band-clock-text')).toHaveTextContent(/Er is nog geen klokmeting/);
    expect(screen.queryByTestId('band-clock-offset')).toBeNull();
  });
});

describe('Band name screen', () => {
  it('reads the name from the band when it opens, and never shows the model as the name', async () => {
    const readName = jest.fn(async () => true);
    await render(withAppData(<BandRenameScreen />, 'en', appData({ bandActions: { ...fixtureBandActions(), readName } }, { bandName: null })));
    expect(readName).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('band-rename-current')).toHaveTextContent('Unknown');
  });

  it('waits for a running sync before reading the name', async () => {
    const readName = jest.fn(async () => true);
    await render(withAppData(<BandRenameScreen />, 'en', appData({ bandActions: { ...fixtureBandActions(), readName } }, { connection: 'syncing' })));
    expect(readName).not.toHaveBeenCalled();
  });

  it('keeps the stored name when the band cannot be read', async () => {
    const readName = jest.fn(async () => false);
    await render(withAppData(<BandRenameScreen />, 'en', appData({ bandActions: { ...fixtureBandActions(), readName } }, { connection: 'disconnected' })));
    expect(readName).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('band-rename-current')).toHaveTextContent('Band A');
  });

  it('counts bytes live and only continues with a new name that fits', async () => {
    await render(withAppData(<BandRenameScreen />, 'en', appData()));
    expect(screen.getByTestId('band-rename-current')).toHaveTextContent('Band A');
    expect(screen.getByTestId('band-rename-hint')).toHaveTextContent('Type a name to continue.');
    expect(screen.getByTestId('band-rename-button').props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByTestId('band-rename-input'), 'Bänd');
    expect(screen.getByTestId('band-rename-count')).toHaveTextContent('5 / 15');
    expect(screen.getByTestId('band-rename-hint')).toHaveTextContent('10 bytes left');
    expect(screen.getByTestId('band-rename-button').props.accessibilityState.disabled).toBe(false);
    await fireEvent.changeText(screen.getByTestId('band-rename-input'), 'é'.repeat(8));
    expect(screen.getByTestId('band-rename-hint')).toHaveTextContent('1 too many. Shorten the name to send it.');
    expect(screen.getByTestId('band-rename-button').props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByTestId('band-rename-input'), 'Band A');
    expect(screen.getByTestId('band-rename-hint')).toHaveTextContent('That is the name the band has now.');
    expect(screen.getByTestId('band-rename-button').props.accessibilityState.disabled).toBe(true);
  });

  it('sends nothing until the change is confirmed, then reads the name back', async () => {
    const rename = jest.fn(async () => true);
    await render(withAppData(<BandRenameScreen />, 'en', appData({ bandActions: { ...fixtureBandActions(), rename } })));
    await fireEvent.changeText(screen.getByTestId('band-rename-input'), ' Band B ');
    await fireEvent.press(screen.getByTestId('band-rename-button'));
    expect(rename).not.toHaveBeenCalled();
    expect(screen.getByText('Rename the band?')).toBeTruthy();
    expect(screen.getByTestId('rename-from-to')).toHaveTextContent(/Band A.*Band B/);
    await fireEvent.press(screen.getByTestId('band-rename-confirm'));
    expect(rename).toHaveBeenCalledWith('Band B');
    await waitFor(() => expect(screen.getByTestId('rename-step-done')).toBeTruthy());
    expect(screen.getByText('The band is now called Band B')).toBeTruthy();
  });

  it('offers a retry when the band did not take the name', async () => {
    const rename = jest.fn(async () => false);
    await render(withAppData(<BandRenameScreen />, 'en', appData({ bandActions: { ...fixtureBandActions(), rename } })));
    await fireEvent.changeText(screen.getByTestId('band-rename-input'), 'Band B');
    await fireEvent.press(screen.getByTestId('band-rename-button'));
    await fireEvent.press(screen.getByTestId('band-rename-confirm'));
    await waitFor(() => expect(screen.getByTestId('rename-step-failed')).toBeTruthy());
    expect(screen.getByText('The band kept its old name')).toBeTruthy();
    expect(screen.getByText(/still listed as Band A/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('band-rename-retry'));
    expect(rename).toHaveBeenCalledTimes(2);
  });

  it('cancels without sending', async () => {
    const rename = jest.fn(async () => true);
    await render(withAppData(<BandRenameScreen />, 'nl', appData({ bandActions: { ...fixtureBandActions(), rename } })));
    await fireEvent.changeText(screen.getByTestId('band-rename-input'), 'Band B');
    await fireEvent.press(screen.getByTestId('band-rename-button'));
    expect(screen.getByText('Band hernoemen?')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('band-rename-cancel'));
    expect(screen.queryByTestId('rename-step-confirm')).toBeNull();
    expect(rename).not.toHaveBeenCalled();
  });
});
