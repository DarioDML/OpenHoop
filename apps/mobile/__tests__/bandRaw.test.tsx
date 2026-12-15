import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactNode } from 'react';

import BandRawScreen from '@/app/band/raw';
import { packetLog } from '@/ble/packetLog';
import { latestMainNight, type HistorySamplesView } from '@/data/historySamples';
import { listRawSessions, saveRawSession, saveRawStream } from '@/data/rawSessions';
import { formatShortDay } from '@/lib/format';

import { fixtureAppData, fixtureRawStreams, withAppData } from './support/appData';

const mockWindow = { width: 412, height: 915, scale: 3, fontScale: 1 };

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

const mockParams: { part?: string } = {};

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/data/rawSessions', () => ({
  ...jest.requireActual<object>('@/data/rawSessions'),
  saveRawSession: jest.fn(async () => ({ name: 'raw-session-20261125-120000.csv', bytes: 10 })),
  saveRawStream: jest.fn(async () => ({ name: 'raw-imu-20261125-120000.csv', bytes: 10 })),
  listRawSessions: jest.fn(() => []),
  deleteRawSession: jest.fn(),
}));

beforeEach(() => {
  Object.assign(mockWindow, { width: 412, height: 915, fontScale: 1 });
});

describe('Band raw data', () => {
  it('offers live streams and recorded data without a part, and shows only the chosen part', async () => {
    delete mockParams.part;
    const view = await render(withAppData(<BandRawScreen />));
    expect(screen.getByTestId('raw-level')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('raw-part-live'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/band/raw', params: { part: 'live' } });
    await fireEvent.press(screen.getByTestId('raw-part-data'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/band/raw', params: { part: 'data' } });
    expect(screen.queryByTestId('stream-hr')).toBeNull();
    expect(screen.queryByTestId('packet-log')).toBeNull();
    await view.unmount();
    mockParams.part = 'live';
    const live = await render(withAppData(<BandRawScreen />));
    expect(screen.getByTestId('stream-hr')).toBeTruthy();
    expect(screen.queryByTestId('packet-log')).toBeNull();
    await live.unmount();
    mockParams.part = 'data';
    await render(withAppData(<BandRawScreen />));
    expect(screen.getByTestId('packet-log')).toBeTruthy();
    expect(screen.queryByTestId('stream-hr')).toBeNull();
  });

  it('switching the optical and motion streams calls rawStreams.start and rawStreams.stop', async () => {
    mockParams.part = 'live';
    const rawStreams = { ...fixtureRawStreams(), start: jest.fn(async () => true), stop: jest.fn(async () => undefined) };
    const view = await render(withAppData(<BandRawScreen />, 'en', { rawStreams }));
    await fireEvent(screen.getByTestId('stream-ppg-toggle'), 'valueChange', true);
    expect(rawStreams.start).toHaveBeenCalledWith('developer', ['optical']);
    await fireEvent(screen.getByTestId('stream-imu-toggle'), 'valueChange', true);
    expect(rawStreams.start).toHaveBeenCalledWith('developer', ['imu']);
    await view.unmount();
    const rawLive = { owners: { developer: ['imu' as const, 'optical' as const], workout: [] }, imu: null, optical: null };
    await render(withAppData(<BandRawScreen />, 'en', { rawStreams, rawLive }));
    await fireEvent(screen.getByTestId('stream-ppg-toggle'), 'valueChange', false);
    expect(rawStreams.stop).toHaveBeenCalledWith('developer', ['optical']);
    await fireEvent(screen.getByTestId('stream-imu-toggle'), 'valueChange', false);
    expect(rawStreams.stop).toHaveBeenCalledWith('developer', ['imu']);
  });

  it('lists the decoded fields that are not used yet, each with what it is', async () => {
    mockParams.part = 'data';
    await render(withAppData(<BandRawScreen />));
    const list = screen.getByTestId('decoded-unused');
    expect(within(list).getByText('Decoded, not used yet')).toBeTruthy();
    for (const [name, line] of [
      ['Activity class', "The band's own guess of what you are doing, such as still or walking."],
      ['Gravity vector', 'Which way the band points, from the motion sensor.'],
      ['Second temperature sensor', 'A second temperature reading from inside the band.'],
      ['ECG lead channels', 'The separate electrode channels of an ECG recording.'],
    ] as const) {
      expect(within(list).getByText(name)).toBeTruthy();
      expect(within(list).getByText(line)).toBeTruthy();
    }
    expect(within(list).queryByText('Wear-detection optics')).toBeNull();
    expect(within(list).getByText('Kept in the raw records; no screen reads them yet.')).toBeTruthy();
  });

  it('shows the four wear-detection fields of the latest check with its time', async () => {
    mockParams.part = 'data';
    const t = Math.floor(Date.UTC(2026, 10, 25, 12, 0) / 1000);
    const wearDetection = jest.fn(async () => ({ t, opticalNear: 800, opticalRatio: 100, ambient: 10, skinTempC: 33 }));
    await render(withAppData(<BandRawScreen />, 'en', { wearDetection }));
    const card = await screen.findByTestId('wear-detect');
    expect(within(card).getByText(/^The latest check the band made to tell whether it is on your wrist: /)).toBeTruthy();
    expect(within(screen.getByTestId('wear-detect-optical-near')).getByText('800')).toBeTruthy();
    expect(within(screen.getByTestId('wear-detect-optical-near')).getByText('Infrared light bounced back from close by. Higher means skin is close to the sensor.')).toBeTruthy();
    expect(within(screen.getByTestId('wear-detect-optical-ratio')).getByText('100')).toBeTruthy();
    expect(within(screen.getByTestId('wear-detect-ambient')).getByText('10')).toBeTruthy();
    expect(within(screen.getByTestId('wear-detect-skin-temp')).getByText('33.0 °C')).toBeTruthy();
    expect(within(screen.getByTestId('wear-detect-skin-temp')).getByText('Wear skin temperature')).toBeTruthy();
  });

  it('shows the wear-detection skin temperature in Fahrenheit and says when the band did not send it', async () => {
    mockParams.part = 'data';
    const settings = { language: 'en' as const, dataSource: 'demo' as const, ownerSince: null, units: 'imperial' as const };
    const view = await render(withAppData(<BandRawScreen />, 'en', { settings, wearDetection: async () => ({ t: 1_000, opticalNear: 1, opticalRatio: 2, ambient: 3, skinTempC: 33 }) }));
    expect(within(await screen.findByTestId('wear-detect-skin-temp')).getByText('91.4 °F')).toBeTruthy();
    await view.unmount();
    await render(withAppData(<BandRawScreen />, 'en', { wearDetection: async () => ({ t: 1_000, opticalNear: 8.75, opticalRatio: 9.5, ambient: 0.0625, skinTempC: null }) }));
    expect(within(await screen.findByTestId('wear-detect-skin-temp')).getByText('The band has not sent this yet')).toBeTruthy();
    expect(within(screen.getByTestId('wear-detect-optical-near')).getByText('8.75')).toBeTruthy();
    expect(within(screen.getByTestId('wear-detect-optical-ratio')).getByText('9.5')).toBeTruthy();
    expect(within(screen.getByTestId('wear-detect-ambient')).getByText('0.0625')).toBeTruthy();
  });

  it('says why there is no wear-detection check yet', async () => {
    mockParams.part = 'data';
    await render(withAppData(<BandRawScreen />));
    expect(await screen.findByTestId('wear-detect-empty')).toBeTruthy();
    expect(screen.queryByTestId('wear-detect-optical-near')).toBeNull();
  });

  it('says the data is raw, in a word and without the letter', async () => {
    mockParams.part = 'data';
    await render(withAppData(<BandRawScreen />));
    expect(screen.getByTestId('raw-level').props.accessibilityLabel).toMatch(/^Raw\. /);
  });

  it('shows last night as movement, skin temperature and beat-interval traces and exports them', async () => {
    mockParams.part = 'data';
    const view: HistorySamplesView = { from: 1_000, to: 30_000, samples: 28_000, motionG: [0.01, 0.2, NaN], skinTempC: [33.1, 34.2, 33.5], rrMs: [970, 1_200, 1_010], skinRange: { low: 33.1, high: 34.2 }, rrRange: { low: 970, high: 1_200 } };
    const exportHistorySamples = jest.fn(async () => true);
    await render(withAppData(<BandRawScreen />, 'en', { historySamples: async () => view, exportHistorySamples }));
    expect(await screen.findByTestId('history-movement')).toBeTruthy();
    expect(screen.getByText('Skin temperature · 33.1–34.2 °C')).toBeTruthy();
    expect(screen.getByText('Beat intervals · 970–1200 ms')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('history-export'));
    expect(exportHistorySamples).toHaveBeenCalled();
  });

  it('dates the night in the caption and reads the samples again only when a new night arrives', async () => {
    mockParams.part = 'data';
    const view: HistorySamplesView = { from: 1_000, to: 30_000, samples: 28_000, motionG: [0.01], skinTempC: [33], rrMs: [1_000], skinRange: null, rrRange: null };
    const historySamples = jest.fn(async () => view);
    const days = fixtureAppData().days;
    const night = latestMainNight(days);
    const last = days[days.length - 1];
    if (night === null || last === undefined) throw new Error('fixture has no night');
    const screenView = await render(withAppData(<BandRawScreen />, 'en', { days, historySamples }));
    expect(await screen.findByText(new RegExp(`^Night ending ${formatShortDay(night.day, 'en').replace('/', '\\/')}: 28000 samples, `))).toBeTruthy();
    expect(historySamples).toHaveBeenCalledTimes(1);

    await screenView.rerender(withAppData(<BandRawScreen />, 'en', { days: [...days], historySamples }));
    expect(historySamples).toHaveBeenCalledTimes(1);

    const shift = (s: number) => s + 86_400;
    const next = { ...last, day: '2099-01-01', sleep: { ...last.sleep, periods: last.sleep.periods.map((p) => ({ ...p, onset: shift(p.onset), offset: shift(p.offset) })) } };
    await screenView.rerender(withAppData(<BandRawScreen />, 'en', { days: [...days, next], historySamples }));
    await waitFor(() => expect(historySamples).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/^Night ending 1\/1: /)).toBeTruthy();
  });

  it('shows the skin temperature range in Fahrenheit for imperial units, and a failed export', async () => {
    mockParams.part = 'data';
    const view: HistorySamplesView = { from: 1_000, to: 30_000, samples: 2, motionG: [0.01], skinTempC: [33], rrMs: [1_000], skinRange: { low: 33, high: 34 }, rrRange: { low: 1_000, high: 1_000 } };
    const settings = { language: 'en' as const, dataSource: 'demo' as const, ownerSince: null, units: 'imperial' as const };
    await render(withAppData(<BandRawScreen />, 'en', { historySamples: async () => view, exportHistorySamples: async () => false, settings }));
    expect(await screen.findByText('Skin temperature · 91.4–93.2 °F')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('history-export'));
    expect(await screen.findByTestId('history-export-failed')).toBeTruthy();
  });

  it('says why there are no history samples yet, at 360 dp and font 1.3 in Dutch', async () => {
    mockParams.part = 'data';
    Object.assign(mockWindow, { width: 360, height: 780, fontScale: 1.3 });
    await render(withAppData(<BandRawScreen />, 'nl', { days: [] }));
    expect(await screen.findByTestId('history-empty')).toBeTruthy();
    expect(screen.queryByTestId('history-export')).toBeNull();
    expect(screen.getByText('Gedecodeerd, nog niet gebruikt')).toBeTruthy();
  });
});

describe('Band raw data: packets and live streams', () => {
  it('shows packets live while open and records a raw session to app storage', async () => {
    mockParams.part = 'data';
    await render(withAppData(<BandRawScreen />));
    expect(screen.getByTestId('packet-log-empty')).toBeTruthy();
    await act(async () => packetLog.record('rx', 'HR hr=66 rr=[904]', Uint8Array.of(1, 2)));
    expect(within(screen.getByTestId('packet-log')).getByText(/HR hr=66/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('record-raw'));
    await act(async () => packetLog.record('tx', 'CMD GET_HELLO seq=1', Uint8Array.of(3)));
    expect(screen.getByText('Stop and save (1 packets)')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('record-raw'));
    await waitFor(() => expect(saveRawSession).toHaveBeenCalledWith(expect.any(Date), [expect.objectContaining({ summary: 'CMD GET_HELLO seq=1' })]));
  });

  it('stops and saves a running recording when the screen closes', async () => {
    mockParams.part = 'data';
    jest.mocked(saveRawSession).mockClear();
    await render(withAppData(<BandRawScreen />));
    await fireEvent.press(screen.getByTestId('record-raw'));
    expect(screen.getByTestId('record-leave')).toBeTruthy();
    await act(async () => packetLog.record('rx', 'ACK GET_HELLO SUCCESS', Uint8Array.of(9)));
    screen.unmount();
    await waitFor(() => expect(saveRawSession).toHaveBeenCalledWith(expect.any(Date), [expect.objectContaining({ summary: 'ACK GET_HELLO SUCCESS' })]));
    expect(packetLog.getState().recording).toBeNull();
  });

  it('exports only the saved sessions, without the database', async () => {
    mockParams.part = 'data';
    jest.mocked(listRawSessions).mockReturnValueOnce([{ name: 'raw-session-20261125-120000.csv', bytes: 10 }]);
    const exportData = jest.fn(async () => undefined);
    await render(withAppData(<BandRawScreen />, 'en', { exportData }));
    await fireEvent.press(screen.getByText('Export sessions'));
    expect(exportData).toHaveBeenCalledWith('sessions');
  });

  it('switches live heart rate in Streams and offers optical and motion streams', async () => {
    mockParams.part = 'live';
    const startLive = jest.fn(async () => undefined);
    await render(withAppData(<BandRawScreen />, 'en', { startLive }));
    await fireEvent(screen.getByTestId('stream-hr-toggle'), 'valueChange', true);
    expect(startLive).toHaveBeenCalled();
    expect(screen.queryByText('Not decoded yet')).toBeNull();
    expect(screen.getByTestId('stream-ppg-toggle')).toBeTruthy();
    expect(screen.getByTestId('stream-imu-toggle')).toBeTruthy();
  });

  it('switching the motion row on starts a developer motion stream, and off stops it', async () => {
    mockParams.part = 'live';
    const rawStreams = { ...fixtureRawStreams(), start: jest.fn(async () => true), stop: jest.fn(async () => undefined) };
    await render(withAppData(<BandRawScreen />, 'en', { rawStreams }));
    await fireEvent(screen.getByTestId('stream-imu-toggle'), 'valueChange', true);
    expect(rawStreams.start).toHaveBeenCalledWith('developer', ['imu']);
  });

  it('leaving Raw data stops the developer streams, even before the screen saw them start', async () => {
    mockParams.part = 'live';
    const rawStreams = { ...fixtureRawStreams(), stop: jest.fn(async () => undefined) };
    const rawLive = { owners: { developer: ['imu' as const], workout: [] }, imu: null, optical: null };
    const view = await render(withAppData(<BandRawScreen />, 'en', { rawStreams, rawLive }));
    await view.unmount();
    expect(rawStreams.stop).toHaveBeenCalledWith('developer');
    rawStreams.stop.mockClear();
    const quiet = await render(withAppData(<BandRawScreen />, 'en', { rawStreams }));
    await quiet.unmount();
    expect(rawStreams.stop).toHaveBeenCalledWith('developer');
  });

  it('keeps a recording whole when a stream restarts while recording', async () => {
    mockParams.part = 'live';
    const second = (t: number) => ({ t, recordIndex: t, rateHz: 100, accel: [[0], [0], [4096]] as [number[], number[], number[]], gyro: [[0], [0], [0]] as [number[], number[], number[]] });
    let seconds = [second(1_000), second(1_001), second(1_002)];
    const rawStreams = { ...fixtureRawStreams(), imuSeconds: () => seconds };
    const rawLive = { owners: { developer: ['imu' as const], workout: [] }, imu: null, optical: null };
    await render(withAppData(<BandRawScreen />, 'en', { rawStreams, rawLive }));
    await fireEvent.press(screen.getByTestId('record-streams'));
    seconds = [second(1_010), second(1_011)];
    await fireEvent.press(screen.getByTestId('record-streams'));
    await waitFor(() => expect(saveRawStream).toHaveBeenCalled());
    const csv = String((saveRawStream as jest.Mock).mock.calls.at(-1)?.[2]);
    expect(csv).toContain('1010000,');
    expect(csv).toContain('1011000,');
  });

  it('saves a running recording when Raw data is left', async () => {
    mockParams.part = 'live';
    const second = (t: number) => ({ t, recordIndex: t, rateHz: 100, accel: [[0], [0], [4096]] as [number[], number[], number[]], gyro: [[0], [0], [0]] as [number[], number[], number[]] });
    let seconds = [second(2_000)];
    const rawStreams = { ...fixtureRawStreams(), imuSeconds: () => seconds };
    const rawLive = { owners: { developer: ['imu' as const], workout: [] }, imu: null, optical: null };
    (saveRawStream as jest.Mock).mockClear();
    await render(withAppData(<BandRawScreen />, 'en', { rawStreams, rawLive }));
    await fireEvent.press(screen.getByTestId('record-streams'));
    seconds = [second(2_000), second(2_001)];
    await screen.unmount();
    await waitFor(() => expect(saveRawStream).toHaveBeenCalledWith('imu', expect.any(Date), expect.stringContaining('2001000,')));
  });

  it('marks a channel explanation as expanded', async () => {
    mockParams.part = 'live';
    const rawLive = {
      owners: { developer: ['optical' as const], workout: [] },
      imu: null,
      optical: { rateHz: 25, seconds: 3, channels: [{ block: 0, slot: 'A' as const, source: 1, detector: 3, drive: 2750, role: 'pulse' as const, samples: [1, 2, 3] }] },
    };
    await render(withAppData(<BandRawScreen />, 'en', { rawLive }));
    const name = screen.getByRole('button', { name: 'What is Pulse · likely green?' });
    expect(name.props.accessibilityState).toMatchObject({ expanded: false });
    await fireEvent.press(name);
    expect(screen.getByRole('button', { name: 'What is Pulse · likely green?' }).props.accessibilityState).toMatchObject({ expanded: true });
    expect(screen.getByTestId('channel-why-0A')).toBeTruthy();
  });

  it('a running stream shows its measured rate, traces and likely channel names', async () => {
    mockParams.part = 'live';
    const fill = (v: number): number[] => new Array<number>(500).fill(v);
    const rawLive = {
      owners: { developer: ['imu' as const, 'optical' as const], workout: [] },
      imu: { rateHz: 100, seconds: 42, tail: { ax: fill(0), ay: fill(0), az: fill(1), gx: fill(0), gy: fill(0), gz: fill(0) } },
      optical: {
        rateHz: 25,
        seconds: 42,
        channels: [
          { block: 0, slot: 'A' as const, source: 1, detector: 3, drive: 2750, role: 'pulse' as const, samples: fill(200_000) },
          { block: 3, slot: 'A' as const, source: 2, detector: 3, drive: 0, role: 'dark' as const, samples: fill(190) },
          { block: 4, slot: 'A' as const, source: 2, detector: 3, drive: 200, role: 'wear' as const, samples: fill(100_000) },
        ],
      },
    };
    await render(withAppData(<BandRawScreen />, 'en', { rawLive }));
    expect(within(screen.getByTestId('stream-imu')).getByText(/100 Hz/)).toBeTruthy();
    expect(within(screen.getByTestId('stream-ppg')).getByText(/25 Hz/)).toBeTruthy();
    expect(screen.getByText('Pulse · likely green')).toBeTruthy();
    expect(screen.getByText('Wear check · likely IR')).toBeTruthy();
    expect(screen.getByText('Dark reference')).toBeTruthy();
    expect(screen.getByTestId('imu-accel-trace')).toBeTruthy();
    expect(screen.getByTestId('imu-gyro-trace')).toBeTruthy();
  });

  it('records the developer streams to CSV files', async () => {
    mockParams.part = 'live';
    (saveRawStream as jest.Mock).mockClear();
    const second = { t: 1_000, recordIndex: 1, rateHz: 100, accel: [[0], [0], [4096]] as [number[], number[], number[]], gyro: [[0], [0], [0]] as [number[], number[], number[]] };
    let seconds = [second];
    const rawStreams = { ...fixtureRawStreams(), imuSeconds: () => seconds };
    const rawLive = { owners: { developer: ['imu' as const], workout: [] }, imu: null, optical: null };
    await render(withAppData(<BandRawScreen />, 'en', { rawStreams, rawLive }));
    await fireEvent.press(screen.getByTestId('record-streams'));
    seconds = [second, { ...second, t: 1_001 }];
    await fireEvent.press(screen.getByTestId('record-streams'));
    await waitFor(() => expect(saveRawStream).toHaveBeenCalledTimes(1));
    expect(saveRawStream).toHaveBeenCalledWith('imu', expect.any(Date), expect.stringContaining('1001000,0.0000,0.0000,1.0000'));
    expect(String((saveRawStream as jest.Mock).mock.calls[0]?.[2])).not.toContain('\r\n1000000,');
  });
});
