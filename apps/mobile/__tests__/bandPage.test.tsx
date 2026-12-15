import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactNode } from 'react';

import BandScreen from '@/app/band/index';
import ReadingsScreen from '@/app/band/readings';
import type { BandEventView, DeviceStatus } from '@/data/types';

import { fixtureAppData, fixtureBandActions, fixtureMotionActions, withAppData } from './support/appData';

const mockWindow = { width: 412, height: 915, scale: 3, fontScale: 1 };
const mockParams: { day?: string } = {};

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

const NOW_S = Math.floor(Date.now() / 1000);

function fullDevice(): DeviceStatus {
  return {
    ...fixtureAppData().device,
    serial: '4A1B2207',
    band: {
      wear: { phase: 'on', since: NOW_S - 7_200 },
      charging: { charging: false, at: NOW_S - 600 },
      boot: { lastBootAt: NOW_S - 18_000, bootCount: 31, rebootReason: 0x1001, signalProcessingVersion: '12.0.6' },
      battery: { percent: 91, estimated: false, fullChargeMah: 185.2, fullChargeAt: NOW_S - 600, cycleCount: 57, reportedAt: NOW_S - 18_000 },
      batteryTemps: null,
    },
    lastSyncAt: NOW_S - 600,
    lastSyncCounts: { saved: 1_284, discarded: 0 },
  };
}

beforeEach(() => {
  Object.assign(mockWindow, { width: 412, height: 915, fontScale: 1 });
  delete mockParams.day;
  jest.mocked(router.push).mockClear();
});

describe('Band page', () => {
  it('shows each status item once on the readings page', async () => {
    await render(withAppData(<ReadingsScreen />, 'en', { device: fullDevice() }));
    expect(screen.getAllByText(/72%/)).toHaveLength(1);
    expect(screen.getAllByText(/50\.36\.2\.0/)).toHaveLength(1);
    expect(screen.getAllByText('Connected')).toHaveLength(1);
    for (const label of ['Connection', 'Band battery', 'Last sync', 'Waiting on the band', 'Time worn', 'History', 'Firmware', 'Restarts', 'Battery health', 'Signal strength']) {
      expect(screen.getAllByText(label)).toHaveLength(1);
    }
    expect(within(screen.getByTestId('band-status-firmware-text')).getByText('50.36.2.0 · signal processing 12.0.6')).toBeTruthy();
    expect(within(screen.getByTestId('band-status-restarts-text')).getByText(/^31 · last/)).toBeTruthy();
    expect(within(screen.getByTestId('band-status-last-sync-text')).getByText(/1284 readings saved/)).toBeTruthy();
    expect(within(screen.getByTestId('band-status-wear-text')).getByText(/On your wrist · since/)).toBeTruthy();
    expect(screen.getByTestId('firmware-note')).toHaveTextContent(/Updates are blocked/);
    expect(screen.getByTestId('hello-wrist')).toBeTruthy();
    expect(screen.getByTestId('battery-temp-cell')).toBeTruthy();
  });

  it('shows the band, its verdict and the way to every reading at the top of the band page', async () => {
    await render(withAppData(<BandScreen />, 'en', { device: fullDevice() }));
    expect(within(screen.getByTestId('band-hero')).getByText('SN 4A1B2207')).toBeTruthy();
    expect(within(screen.getByTestId('band-verdict')).getByText('All good')).toBeTruthy();
    expect(within(screen.getByTestId('readings-row')).getByText('All band readings')).toBeTruthy();
    expect(within(screen.getByTestId('diagnostics-row')).getByText('Something wrong with the band?')).toBeTruthy();
    expect(screen.getByTestId('band-actions-note')).toHaveTextContent('Find buzzes until you tap stop. Buzz is one short buzz. The band has to be near.');
    expect(screen.getByTestId('firmware-foot')).toHaveTextContent(/^Updates are blocked\. Firmware updates can change the data format/);
    expect(screen.queryByTestId('band-status-battery')).toBeNull();
  });

  it('renders the recent band events newest first', async () => {
    const events: BandEventView[] = [
      { t: NOW_S - 7_200, kind: 'wear', text: 'bandPage.event.wearOn' },
      { t: NOW_S - 600, kind: 'sync', text: 'bandPage.event.synced', params: { count: 1_284 } },
      { t: NOW_S - 3_600, kind: 'charger', text: 'bandPage.event.chargeStop' },
    ];
    const bandEvents = jest.fn(async () => events);
    await render(withAppData(<ReadingsScreen />, 'en', { bandEvents }));
    await waitFor(() => expect(screen.getByTestId('band-event-0')).toBeTruthy());
    expect(within(screen.getByTestId('band-event-0')).getByText('Synced 1284 readings')).toBeTruthy();
    expect(within(screen.getByTestId('band-event-1')).getByText('Charger removed')).toBeTruthy();
    expect(within(screen.getByTestId('band-event-2')).getByText('On wrist')).toBeTruthy();
    expect(screen.queryByTestId('band-events-empty')).toBeNull();
  });

  it('says so when no band events are stored', async () => {
    await render(withAppData(<ReadingsScreen />));
    expect(await screen.findByTestId('band-events-empty')).toBeTruthy();
  });

  it('offers unpair behind the safety lock sheet', async () => {
    await render(withAppData(<BandScreen />, 'en', { settings: { ...fixtureAppData().settings, dataSource: 'band' } }));
    const row = screen.getByTestId('danger-entry');
    expect(within(row).getByText('This phone forgets the band; your history stays')).toBeTruthy();
    await fireEvent.press(row);
    expect(router.push).toHaveBeenCalledWith('/settings/safety-lock');
  });

  it('cannot unpair the demo band', async () => {
    await render(withAppData(<BandScreen />));
    expect(screen.getByTestId('danger-entry').props.accessibilityState.disabled).toBe(true);
  });

  it('has nothing to unpair once the band waits to be paired again', async () => {
    const base = fixtureAppData();
    await render(withAppData(<BandScreen />, 'en', { settings: { ...base.settings, dataSource: 'band' }, backup: { ...base.backup, pairAgain: true } }));
    const row = screen.getByTestId('danger-entry');
    expect(within(row).getByText('No band paired on this phone')).toBeTruthy();
    expect(row.props.accessibilityState.disabled).toBe(true);
    expect(within(screen.getByTestId('pair-link')).getByText('Pair a band')).toBeTruthy();
  });

  it('shows the battery health the band reports, with what the figure means', async () => {
    await render(withAppData(<ReadingsScreen />, 'en', { device: fullDevice() }));
    const row = within(screen.getByTestId('band-status-battery-health'));
    expect(row.getByText('91% of its original capacity')).toBeTruthy();
    expect(row.getByText('185 mAh on a full charge · 57 charge cycles at the last restart, 5 h ago')).toBeTruthy();
    expect(row.getByText("The band's own measure of how much charge its battery holds compared with new.")).toBeTruthy();
    expect(row.queryByText('Not reported')).toBeNull();
  });

  it('counts a single charge cycle in the singular', async () => {
    const device = fullDevice();
    const battery = { percent: 100, estimated: false, fullChargeMah: 203.6, fullChargeAt: NOW_S - 600, cycleCount: 1, reportedAt: NOW_S - 18_000 };
    await render(withAppData(<ReadingsScreen />, 'en', { device: { ...device, band: device.band === null ? null : { ...device.band, battery } } }));
    expect(within(screen.getByTestId('band-status-battery-health')).getByText('204 mAh on a full charge · 1 charge cycle at the last restart, 5 h ago')).toBeTruthy();
  });

  it('shows the full charge alone until the band has restarted once, and says why', async () => {
    const device = fullDevice();
    const battery = { percent: null, estimated: false, fullChargeMah: 185.2, fullChargeAt: NOW_S - 600, cycleCount: null, reportedAt: null };
    await render(withAppData(<ReadingsScreen />, 'en', { device: { ...device, band: device.band === null ? null : { ...device.band, battery } } }));
    const row = within(screen.getByTestId('band-status-battery-health'));
    expect(row.getByText('185 mAh on a full charge')).toBeTruthy();
    expect(row.getByText('The band gives a percentage and its charge cycles in the log it writes when it restarts. OpenHoop has not read one yet.')).toBeTruthy();
    expect(row.queryByText(/% of its original capacity/)).toBeNull();
  });

  it('says so when the percentage is an estimate from a full charge that changed since the restart', async () => {
    const device = fullDevice();
    const battery = { percent: 86, estimated: true, fullChargeMah: 176, fullChargeAt: NOW_S - 600, cycleCount: 57, reportedAt: NOW_S - 18_000 };
    await render(withAppData(<ReadingsScreen />, 'en', { device: { ...device, band: device.band === null ? null : { ...device.band, battery } } }));
    const row = within(screen.getByTestId('band-status-battery-health'));
    expect(row.getByText('86% of its original capacity')).toBeTruthy();
    expect(row.getByText("Estimated from the band's figure at its last restart and the full charge it reports now.")).toBeTruthy();
    expect(row.queryByText(/The band's own measure/)).toBeNull();
  });

  it('says why the battery health is missing before the band sent it', async () => {
    await render(withAppData(<ReadingsScreen />));
    const row = within(screen.getByTestId('band-status-battery-health'));
    expect(row.getByText('The band has not sent this yet')).toBeTruthy();
    expect(row.queryByText('The band does not report this')).toBeNull();
  });

  it('shows the signal strength seen at pairing, or that it was not seen yet', async () => {
    const lastSignal = () => ({ rssi: -61, at: NOW_S - 120, source: 'pairing' as const });
    const settings = { ...fixtureAppData().settings, dataSource: 'band' as const };
    const view = await render(withAppData(<ReadingsScreen />, 'en', { lastSignal, settings }));
    expect(within(screen.getByTestId('band-status-signal-text')).getByText('-61 dBm · medium signal')).toBeTruthy();
    expect(within(screen.getByTestId('band-status-signal-text')).getByText(/^Seen at pairing, /)).toBeTruthy();
    expect(within(screen.getByTestId('band-status-signal-text')).getByText('Measured in dBm: the closer to 0, the stronger the signal.')).toBeTruthy();
    await view.unmount();
    await render(withAppData(<ReadingsScreen />, 'en', { settings }));
    expect(within(screen.getByTestId('band-status-signal-text')).getByText(/^Not seen yet/)).toBeTruthy();
  });

  it('says demo data has no radio signal', async () => {
    const lastSignal = () => ({ rssi: -61, at: NOW_S - 120, source: 'pairing' as const });
    await render(withAppData(<ReadingsScreen />, 'en', { lastSignal }));
    expect(within(screen.getByTestId('band-status-signal-text')).getByText('Demo data has no radio signal')).toBeTruthy();
    expect(within(screen.getByTestId('band-status-signal-text')).queryByText(/dBm ·/)).toBeNull();
  });

  it('shows a warning verdict for a locked band and explains the lock once', async () => {
    const base = fixtureAppData();
    await render(withAppData(<BandScreen />, 'en', { device: { ...fullDevice(), lockState: 'locked' }, days: base.days }));
    expect(within(screen.getByTestId('band-verdict')).getByText('Data withheld')).toBeTruthy();
    expect(screen.queryByText('All good')).toBeNull();
    expect(screen.getAllByText('The band is withholding its data')).toHaveLength(1);
    expect(screen.getAllByText(/holds its history back while it has no valid certificate/)).toHaveLength(1);
    expect(screen.queryByText('Withheld by the band')).toBeNull();
  });

  it('explains every missing status value instead of saying Unknown', async () => {
    const base = fixtureAppData().device;
    const rows = ['band-status-wear', 'band-status-charging', 'band-status-firmware', 'band-status-restarts', 'band-status-waiting'];
    const unpaired: DeviceStatus = { ...base, name: null, model: null, firmware: null, lastSyncAt: null, backlogPages: null, band: null, connection: 'disconnected', lockState: 'unknown' };
    let view = await render(withAppData(<ReadingsScreen />, 'en', { device: unpaired, days: [] }));
    for (const id of rows) expect(within(screen.getByTestId(`${id}-text`)).getByText('Pair a band to see this')).toBeTruthy();
    expect(screen.queryByText('Unknown')).toBeNull();
    await view.unmount();

    const firstSync: DeviceStatus = { ...base, firmware: null, lastSyncAt: null, backlogPages: null, band: null };
    view = await render(withAppData(<ReadingsScreen />, 'en', { device: firstSync }));
    for (const id of rows) expect(within(screen.getByTestId(`${id}-text`)).getByText('Known after the first sync')).toBeTruthy();
    expect(screen.queryByText('Unknown')).toBeNull();
    await view.unmount();

    const notSent: DeviceStatus = { ...base, backlogPages: null, band: { wear: null, charging: null, boot: { lastBootAt: null, bootCount: null, rebootReason: null, signalProcessingVersion: null }, battery: null, batteryTemps: null } };
    await render(withAppData(<ReadingsScreen />, 'en', { device: notSent }));
    for (const id of ['band-status-wear', 'band-status-charging', 'band-status-restarts']) {
      expect(within(screen.getByTestId(`${id}-text`)).getByText('The band has not sent this yet')).toBeTruthy();
    }
    expect(within(screen.getByTestId('band-status-waiting-text')).getByText('Known at the next connection')).toBeTruthy();
    expect(screen.queryByText('Unknown')).toBeNull();
  });

  it('shows the time worn for the viewed day and explains a missing one', async () => {
    const worn = (value: number) => ({ value, reason: null, coverage: 1, algo: 'wear@1' });
    const days = fixtureAppData().days.map((day, index, all) => ({
      ...day,
      worn: index === all.length - 1 ? worn(50_400) : index === all.length - 2 ? worn(36_000) : undefined,
    }));
    const previous = days[days.length - 2];
    const first = days[0];
    if (previous === undefined || first === undefined) throw new Error('fixture has too few days');
    const view = await render(withAppData(<ReadingsScreen />, 'en', { days }));
    expect(within(screen.getByTestId('band-status-worn')).getByText('Time worn')).toBeTruthy();
    expect(within(screen.getByTestId('band-status-worn')).getByText(/^14 ?h/)).toBeTruthy();
    await view.unmount();

    mockParams.day = previous.day;
    const past = await render(withAppData(<ReadingsScreen />, 'en', { days }));
    expect(within(screen.getByTestId('band-status-worn')).getByText(/^10 ?h/)).toBeTruthy();
    await past.unmount();

    mockParams.day = first.day;
    await render(withAppData(<ReadingsScreen />, 'en', { days }));
    expect(screen.getByTestId('band-status-worn-value-why')).toBeTruthy();
  });

  it('counts one reading in the singular', async () => {
    const device = { ...fullDevice(), lastSyncCounts: { saved: 1, discarded: 0 } };
    const view = await render(withAppData(<ReadingsScreen />, 'en', { device }));
    expect(within(screen.getByTestId('band-status-last-sync-text')).getByText(/· 1 reading saved$/)).toBeTruthy();
    await view.unmount();
    await render(withAppData(<ReadingsScreen />, 'nl', { device }));
    expect(within(screen.getByTestId('band-status-last-sync-text')).getByText(/· 1 meting bewaard$/)).toBeTruthy();
  });

  it('syncs, pairs and opens the sub-pages', async () => {
    const sync = jest.fn(async () => undefined);
    await render(withAppData(<BandScreen />, 'en', { sync }));
    await fireEvent.press(screen.getByTestId('sync-button'));
    expect(sync).toHaveBeenCalled();
    for (const [id, href] of [
      ['pair-link', '/onboarding/pair'],
      ['pack-row', '/band/battery-pack'],
      ['readings-row', '/band/readings'],
      ['diagnostics-row', '/band/diagnostics'],
    ] as const) {
      await fireEvent.press(screen.getByTestId(id));
      expect(router.push).toHaveBeenCalledWith(href);
    }
  });

  it('opens the restarts part of diagnostics from the readings page', async () => {
    await render(withAppData(<ReadingsScreen />, 'en', { device: fullDevice() }));
    await fireEvent.press(screen.getByTestId('band-status-restarts'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/band/diagnostics', params: { part: 'restarts' } });
  });

  it('keeps the worn since date and the official app choice on the band page', async () => {
    const base = fixtureAppData();
    const updateUserData = jest.fn(async () => true);
    await render(withAppData(<BandScreen />, 'en', { updateUserData, settings: { ...base.settings, ownerSince: '2025-01-01' } }));
    expect(screen.getByTestId('setting-row-wornSince-value')).toHaveTextContent('2025-01-01');
    await fireEvent.press(screen.getByTestId('setting-row-wornSince'));
    expect(screen.getByTestId('owner-since-input')).toBeTruthy();
    expect(screen.getByTestId('official-app-guide')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('official-mode-switch'));
    expect(updateUserData).toHaveBeenCalledWith({ officialAppMode: 'switch' });
  });

  it('shows the short sync by itself row for the real band and hides it for the demo band', async () => {
    const base = fixtureAppData();
    const view = await render(withAppData(<BandScreen />, 'en', { settings: { ...base.settings, dataSource: 'band' } }));
    expect(within(screen.getByTestId('auto-sync-row')).getByText('Sync by itself')).toBeTruthy();
    await view.unmount();
    await render(withAppData(<BandScreen />));
    expect(screen.queryByTestId('auto-sync-row')).toBeNull();
  });

  it('shows the locked card for a locked band and explains an unknown history state', async () => {
    const base = fixtureAppData();
    const view = await render(withAppData(<BandScreen />, 'en', { device: { ...base.device, lockState: 'locked' } }));
    expect(screen.getByText('The band is withholding its data')).toBeTruthy();
    await view.unmount();
    await render(withAppData(<ReadingsScreen />, 'en', { device: { ...base.device, lockState: 'unknown' } }));
    expect(within(screen.getByTestId('band-status-history-text')).getByText('Not known before the first sync')).toBeTruthy();
  });

  it('buzzes, finds and stops the band, and switches the broadcast and motion', async () => {
    const buzz = jest.fn(async () => true);
    const stopBuzz = jest.fn(async () => true);
    const setHeartRateBroadcast = jest.fn(async () => true);
    const setHighRate = jest.fn(async () => true);
    const base = fixtureAppData();
    await render(
      withAppData(<BandScreen />, 'en', {
        bandActions: { ...fixtureBandActions(), buzz, stopBuzz, setHeartRateBroadcast },
        motionActions: { ...fixtureMotionActions(), setHighRate },
        device: { ...base.device, hrBroadcast: { on: false, at: NOW_S - 3_600 } },
      }),
    );
    await fireEvent.press(screen.getByTestId('buzz-test'));
    expect(buzz).toHaveBeenCalledWith('test');
    await fireEvent.press(screen.getByTestId('buzz-find'));
    expect(buzz).toHaveBeenCalledWith('find');
    await fireEvent.press(await screen.findByTestId('buzz-stop'));
    expect(stopBuzz).toHaveBeenCalled();
    await fireEvent(screen.getByTestId('hr-toggle'), 'valueChange', true);
    expect(setHeartRateBroadcast).toHaveBeenCalledWith(true);
    expect(screen.getByTestId('hr-broadcast-status')).toBeTruthy();
    await fireEvent(screen.getByTestId('motion-toggle'), 'valueChange', true);
    expect(setHighRate).toHaveBeenCalledWith(true);
  });

  it('switches automatic sets', async () => {
    const setAutoSets = jest.fn(async () => true);
    await render(withAppData(<BandScreen />, 'en', { motionActions: { ...fixtureMotionActions(), setAutoSets } }));
    expect(screen.getByText('The band finds your sets and counts reps during a workout. Still being tested.')).toBeTruthy();
    await fireEvent(screen.getByTestId('auto-sets-toggle'), 'valueChange', true);
    expect(setAutoSets).toHaveBeenCalledWith(true);
  });

  it('stores the wear location picked in the sheet', async () => {
    const updateUserData = jest.fn(async () => true);
    await render(withAppData(<BandScreen />, 'en', { updateUserData }));
    await fireEvent.press(screen.getByTestId('wear-row'));
    await fireEvent.press(screen.getByTestId('wear-bicep'));
    expect(updateUserData).toHaveBeenCalledWith({ wearLocation: 'bicep' });
  });

  it('switches the low battery reminder, which starts on, and offers to turn notifications on', async () => {
    const updateUserData = jest.fn(async () => true);
    const setNotificationsEnabled = jest.fn(async () => 'granted' as const);
    await render(withAppData(<BandScreen />, 'en', { updateUserData, setNotificationsEnabled }));
    const row = within(screen.getByTestId('low-battery-row'));
    expect(row.getByText('Low battery reminder')).toBeTruthy();
    expect(row.getByText('A phone notification when the band was last below 15% and has not synced for 12 hours.')).toBeTruthy();
    expect(screen.getByTestId('low-battery-foot')).toHaveTextContent('One reminder each time it happens. It stops once the band syncs again.');
    expect(screen.getByTestId('low-battery-notifications-off')).toHaveTextContent(/Phone notifications are off/);
    await fireEvent.press(screen.getByTestId('low-battery-notifications-on'));
    expect(setNotificationsEnabled).toHaveBeenCalledWith(true);
    await fireEvent(screen.getByTestId('low-battery-toggle'), 'valueChange', false);
    expect(updateUserData).toHaveBeenCalledWith({ notifications: expect.objectContaining({ lowBattery: false }) });
  });

  it('shows the battery at the last sync once the band went quiet on a low battery', async () => {
    const lastSyncAt = NOW_S - 14 * 3_600;
    const quiet: DeviceStatus = { ...fullDevice(), batteryPercent: null, syncBatteryPercent: 10, lastSyncAt, connection: 'disconnected' };
    const sent = { kind: 'lowBattery' as const, id: `battery:${lastSyncAt * 1000}`, at: (lastSyncAt + 12 * 3_600) * 1000, percent: 10, read: false };
    await render(withAppData(<BandScreen />, 'en', { device: quiet, inbox: [sent] }));
    const card = within(screen.getByTestId('band-low-battery'));
    expect(card.getByText('10%')).toBeTruthy();
    expect(card.getByText('Battery at the last sync')).toBeTruthy();
    expect(card.getByText(/14 h ago|14 hours ago/)).toBeTruthy();
    expect(card.getByText(/^No sync since then\. .* The reminder went to this phone at \d\d:\d\d\.$/)).toBeTruthy();
  });

  it('shows no low battery card while the band syncs', async () => {
    await render(withAppData(<BandScreen />, 'en', { device: { ...fullDevice(), syncBatteryPercent: 10 } }));
    expect(screen.queryByTestId('band-low-battery')).toBeNull();
  });

  it('holds at 360 dp with font scale 1.3 in Dutch, without a band paired', async () => {
    Object.assign(mockWindow, { width: 360, height: 780, fontScale: 1.3 });
    const empty: DeviceStatus = { ...fixtureAppData().device, name: null, model: null, firmware: null, batteryPercent: null, lastSyncAt: null, backlogPages: null, lockState: 'unknown', connection: 'disconnected' };
    const view = await render(withAppData(<BandScreen />, 'nl', { device: empty, days: [] }));
    expect(within(screen.getByTestId('band-verdict')).getByText('Band niet verbonden')).toBeTruthy();
    expect(within(screen.getByTestId('danger-entry')).getByText('Geen band gekoppeld op deze telefoon')).toBeTruthy();
    expect(within(screen.getByTestId('pair-link')).getByText('Een band koppelen')).toBeTruthy();
    expect(within(screen.getByTestId('readings-row')).getByText('Alle metingen van de band')).toBeTruthy();
    await view.unmount();
    await render(withAppData(<ReadingsScreen />, 'nl', { device: empty, days: [] }));
    expect(within(screen.getByTestId('band-status-battery-health')).getByText('Koppel een band om dit te zien')).toBeTruthy();
    expect(within(screen.getByTestId('band-status-battery')).getByText('Batterij band')).toBeTruthy();
  });

  it('shows the battery health in Dutch at 360 dp with font scale 1.3', async () => {
    Object.assign(mockWindow, { width: 360, height: 780, fontScale: 1.3 });
    await render(withAppData(<ReadingsScreen />, 'nl', { device: fullDevice() }));
    const row = within(screen.getByTestId('band-status-battery-health'));
    expect(row.getByText('91% van de oorspronkelijke capaciteit')).toBeTruthy();
    expect(row.getByText('185 mAh bij een volle lading · 57 laadcycli bij de laatste herstart, 5 u geleden')).toBeTruthy();
    expect(row.getByText('De eigen meting van de band: hoeveel lading de batterij nog vasthoudt vergeleken met nieuw.')).toBeTruthy();
  });
});
