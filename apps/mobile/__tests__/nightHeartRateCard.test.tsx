import type { DayRecord } from '@openhoop/core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { mainNightSpan } from '@/data/dailyDerived';
import { createFixtureDays } from '@/data/fixtureSource';
import { formatClock } from '@/lib/format';

import { FIXTURE_NOW, withAppData } from './support/appData';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import { NightHeartRateCard } from '@/ui/sleep/NightHeartRateCard';

const fixture = createFixtureDays(FIXTURE_NOW);

function nightDays(awakeAvg: number | null, dip: number | null): { days: DayRecord[]; day: DayRecord; onset: number } {
  const today = fixture[fixture.length - 1];
  const before = fixture[fixture.length - 2];
  if (today === undefined || before === undefined) throw new Error('fixture needs two days');
  const span = mainNightSpan(today);
  if (span === null) throw new Error('fixture day needs a night');
  const day: DayRecord = { ...today, sleep: { ...today.sleep, hrDip: { value: dip, reason: dip === null ? 'low-coverage' : null, coverage: 1, algo: 'sleep.hr-dip@1' } } };
  return { days: [{ ...before, end: today.start, heartRate: { ...before.heartRate, awakeAvg } }, day], day, onset: span.onset };
}

async function layout(): Promise<void> {
  await fireEvent(screen.getByTestId('chart-sleep-hr'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 120 } } });
}

describe('NightHeartRateCard', () => {
  it('draws the scale, the evening and sleeping lines, the lowest point, the stage strip and the stat row', async () => {
    const { days, day, onset } = nightDays(62, 14.2);
    const heartRateBetween = jest.fn(async () => [
      { t: onset, hr: 60 },
      { t: onset + 600, hr: 49 },
      { t: onset + 1200, hr: 53 },
      { t: onset + 1800, hr: 69 },
    ]);
    const sleepStagesBetween = jest.fn(async () => [
      { t: onset, stage: 'wake' as const },
      { t: onset + 30, stage: 'light' as const },
      { t: onset + 60, stage: 'deep' as const },
    ]);
    await render(withAppData(<NightHeartRateCard day={day} />, 'en', { days, heartRateBetween, sleepStagesBetween }));
    await waitFor(() => expect(screen.getByTestId('hr-min')).toHaveTextContent('Min49bpm'));
    expect(heartRateBetween).toHaveBeenCalledWith(onset, expect.any(Number), 600);
    await layout();
    expect(screen.getByTestId('hr-scale-50')).toHaveTextContent('50');
    expect(screen.getByTestId('hr-scale-70')).toHaveTextContent('70');
    expect(screen.getByTestId('hr-line-evening')).toHaveTextContent('Evening, awake 62');
    expect(screen.getByTestId('hr-line-asleep')).toHaveTextContent('Asleep avg 58');
    expect(screen.getByTestId('hr-lowest')).toHaveTextContent(`49 · ${formatClock(onset + 600, day.tzOffsetS)}`);
    await waitFor(() => expect(screen.getByTestId('hr-stage-strip')).toBeTruthy());
    expect(screen.getByTestId('hr-stat-lowest')).toHaveTextContent('49');
    expect(screen.getByTestId('hr-stat-average')).toHaveTextContent('58');
    expect(screen.getByTestId('hr-stat-highest')).toHaveTextContent('69');
    expect(screen.getByTestId('hr-stat-dip')).toHaveTextContent('14%');
    expect(screen.getByTestId('hr-note')).toHaveTextContent(/Strip = sleep stages/);
  });

  it('leaves out the evening line and explains the dip when there is no evening reading', async () => {
    const { days, day, onset } = nightDays(null, null);
    const heartRateBetween = async () => [
      { t: onset, hr: 55 },
      { t: onset + 600, hr: 50 },
    ];
    await render(withAppData(<NightHeartRateCard day={day} />, 'en', { days, heartRateBetween }));
    await waitFor(() => expect(screen.getByTestId('hr-min')).toBeTruthy());
    await layout();
    expect(screen.queryByTestId('hr-line-evening')).toBeNull();
    expect(screen.getByTestId('hr-line-asleep')).toBeTruthy();
    expect(screen.getByTestId('hr-stat-dip-why')).toBeTruthy();
    expect(screen.getByTestId('hr-stages-none')).toBeTruthy();
  });

  it('gives a reason when the night has no heart rate', async () => {
    const { days, day } = nightDays(62, 10);
    await render(withAppData(<NightHeartRateCard day={day} />, 'en', { days, heartRateBetween: async () => [] }));
    await waitFor(() => expect(screen.getByTestId('hr-none')).toHaveTextContent('No heart rate readings for this night.'));
    expect(screen.queryByTestId('chart-sleep-hr')).toBeNull();
    expect(screen.getByTestId('hr-stat-dip')).toHaveTextContent('10%');
    expect(screen.queryByTestId('hr-stat-lowest')).toBeNull();
  });

  it('gives a reason on a day without a night', async () => {
    const { days, day } = nightDays(62, 10);
    const empty: DayRecord = { ...day, sleep: { ...day.sleep, periods: [] } };
    const heartRateBetween = jest.fn(async () => []);
    await render(withAppData(<NightHeartRateCard day={empty} />, 'en', { days, heartRateBetween }));
    expect(screen.getByTestId('hr-none')).toBeTruthy();
    expect(heartRateBetween).not.toHaveBeenCalled();
  });

  it('speaks Dutch', async () => {
    const { days, day, onset } = nightDays(62, 14);
    const heartRateBetween = async () => [
      { t: onset, hr: 60 },
      { t: onset + 600, hr: 50 },
    ];
    await render(withAppData(<NightHeartRateCard day={day} />, 'nl', { days, heartRateBetween }));
    await waitFor(() => expect(screen.getByTestId('hr-min')).toBeTruthy());
    await layout();
    expect(screen.getByTestId('hr-line-evening')).toHaveTextContent('Avond, wakker 62');
    expect(screen.getByTestId('hr-line-asleep')).toHaveTextContent('Slapend gem. 55');
    expect(screen.getByText('Laagste')).toBeTruthy();
    expect(screen.getByText('Daling')).toBeTruthy();
  });
});
