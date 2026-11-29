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

import { TERMS } from '@/data/terms';
import { translate } from '@/i18n';
import { NightHeartRateCard, lineLabelTops } from '@/ui/sleep/NightHeartRateCard';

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
    expect(screen.getByTestId('hr-line-asleep')).toHaveTextContent('Asleep avg 53');
    expect(screen.getByTestId('hr-lowest')).toHaveTextContent(`49 · ${formatClock(onset + 600, day.tzOffsetS)}`);
    await waitFor(() => expect(screen.getByTestId('hr-stage-strip')).toBeTruthy());
    expect(screen.getByTestId('hr-stat-lowest')).toHaveTextContent('49');
    expect(screen.getByTestId('hr-stat-average')).toHaveTextContent('53');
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
    expect(screen.getByTestId('hr-evening-none')).toHaveTextContent(/Needs more nights first|No awake reading/);
    await fireEvent.press(screen.getByTestId('hr-evening-none-why'));
    expect(screen.getByTestId('why-sheet')).toBeTruthy();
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
    expect(screen.getByTestId('hr-line-asleep')).toHaveTextContent('Slapend gem. 53');
    expect(screen.getByText('Laagste')).toBeTruthy();
    expect(screen.getByText('Daling')).toBeTruthy();
  });
});

describe('NightHeartRateCard labels', () => {
  it('explains the evening and sleeping lines from their labels', async () => {
    const { days, day, onset } = nightDays(62, 14);
    const heartRateBetween = async () => [
      { t: onset, hr: 60 },
      { t: onset + 600, hr: 50 },
    ];
    await render(withAppData(<NightHeartRateCard day={day} />, 'en', { days, heartRateBetween }));
    await waitFor(() => expect(screen.getByTestId('hr-min')).toBeTruthy());
    await layout();
    await fireEvent.press(screen.getByTestId('hr-line-evening'));
    expect(screen.getByTestId('about-sheet')).toHaveTextContent(translate('en', TERMS.eveningHr.name), { exact: false });
  });

  it('names the dip with its short term name and lets Dutch stat labels wrap', async () => {
    const { days, day, onset } = nightDays(62, 14);
    const heartRateBetween = async () => [
      { t: onset, hr: 60 },
      { t: onset + 600, hr: 50 },
    ];
    await render(withAppData(<NightHeartRateCard day={day} />, 'nl', { days, heartRateBetween }));
    await waitFor(() => expect(screen.getByTestId('hr-min')).toBeTruthy());
    expect(screen.getByTestId('hr-stat-dip-name')).toHaveTextContent(translate('nl', TERMS.hrDip.shortName), { exact: false });
    expect(screen.getByText('Gemiddeld').props.numberOfLines).toBe(2);
    expect(screen.getByText('Gemiddeld').props.allowFontScaling).toBe(false);
  });

  it('puts the evening label above its line when it is higher, and the asleep label below', () => {
    const tops = lineLabelTops({ eveningY: 30, averageY: 70, lowestY: 100, labelH: 14, chartH: 120 });
    expect(tops.evening).toBeLessThan(30);
    expect(tops.asleep).toBeGreaterThan(70);
  });

  it('swaps sides when the evening line sits below the average', () => {
    const tops = lineLabelTops({ eveningY: 90, averageY: 50, lowestY: 110, labelH: 14, chartH: 120 });
    expect(tops.evening).toBeGreaterThan(90);
    expect(tops.asleep).toBeLessThan(50);
  });

  it('lifts the asleep label above its line when the lowest point is close below it', () => {
    const tops = lineLabelTops({ eveningY: 30, averageY: 70, lowestY: 80, labelH: 14, chartH: 120 });
    expect(tops.asleep).toBeLessThan(70);
  });

  it('keeps every label inside the chart', () => {
    const tops = lineLabelTops({ eveningY: 2, averageY: 118, lowestY: 60, labelH: 14, chartH: 120 });
    expect(tops.evening).toBeGreaterThanOrEqual(0);
    expect(tops.asleep).toBeLessThanOrEqual(120 - 14);
  });
});
