import type { DayRecord } from '@openhoop/core';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';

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
import { NightHeartRateCard, clearLabelLeft, lineLabelTops, placeAsleepLabel, timeAxisTicks, type Box } from '@/ui/sleep/NightHeartRateCard';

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

describe('NightHeartRateCard time axis', () => {
  const HOUR = 3600;
  const midnight = 1_767_225_600;
  const from = midnight - HOUR / 2;
  const to = midnight + 6 * HOUR + 50 * 60;
  const width = 258;
  const x = (t: number): number => ((t - from) / (to - from)) * width;
  const hourTicks = [2, 4, 6].map((hours) => midnight + hours * HOUR);

  it('drops a tick whose label would run into the end label', () => {
    const shown = timeAxisTicks({ ticks: [from, ...hourTicks, to], x, width, labelW: 45, gap: 4 });
    for (let i = 1; i < shown.length; i += 1) {
      const prev = shown[i - 1];
      const next = shown[i];
      if (prev === undefined || next === undefined) throw new Error('missing tick');
      expect(next.left).toBeGreaterThanOrEqual(prev.left + 45 + 4);
    }
    expect(shown[0]?.tick).toBe(from);
    expect(shown.at(-1)?.tick).toBe(to);
    expect(shown.map((tick) => tick.tick)).not.toContain(hourTicks[2]);
    expect(shown).toHaveLength(4);
  });

  it('keeps every tick when the chart is wide enough', () => {
    const wide = (t: number): number => ((t - from) / (to - from)) * 900;
    expect(timeAxisTicks({ ticks: [from, ...hourTicks, to], x: wide, width: 900, labelW: 45, gap: 4 })).toHaveLength(5);
  });

  it('never overlaps two time labels on a narrow card', async () => {
    const { days, day, onset } = nightDays(62, 14);
    const heartRateBetween = async () => [
      { t: onset, hr: 60 },
      { t: onset + 600, hr: 50 },
    ];
    await render(withAppData(<NightHeartRateCard day={day} />, 'en', { days, heartRateBetween }));
    await waitFor(() => expect(screen.getByTestId('hr-min')).toBeTruthy());
    await fireEvent(screen.getByTestId('chart-sleep-hr'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 200, height: 120 } } });
    const boxes = screen.getAllByTestId(/^hr-tick-/).map((label) => StyleSheet.flatten(label.props.style));
    expect(boxes.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < boxes.length; i += 1) {
      expect(Number(boxes[i]?.left)).toBeGreaterThanOrEqual(Number(boxes[i - 1]?.left) + Number(boxes[i - 1]?.width));
    }
  });
});

describe('NightHeartRateCard asleep label', () => {
  it('moves along its line to where the trace is not', () => {
    const points = Array.from({ length: 40 }, (_, i) => ({ x: i * 8, y: i >= 18 && i <= 30 ? 70 : 40 }));
    const left = clearLabelLeft({ points, top: 62, height: 14, width: 60, plotWidth: 320, preferred: 192, avoid: [] });
    const inside = points.filter((p) => p.x >= left - 2 && p.x <= left + 62 && p.y >= 60 && p.y <= 78);
    expect(inside).toHaveLength(0);
    expect(left).toBe(248);
  });

  it('may use the last spot at the right edge', () => {
    const points = [0, 65, 130, 195, 260.5].map((x) => ({ x, y: 70 })).concat([{ x: 262, y: 20 }]);
    expect(clearLabelLeft({ points, top: 62, height: 14, width: 60, plotWidth: 323, preferred: 0, avoid: [] })).toBe(263);
  });

  it('drops below its line when the evening label leaves no room beside it on a low-dip night', () => {
    const chartH = 120;
    const labelH = 14;
    const plotWidth = 256;
    const eveningY = 60;
    const averageY = 64;
    const lowestY = 72;
    const tops = lineLabelTops({ eveningY, averageY, lowestY, labelH, chartH });
    if (tops.evening === null) throw new Error('evening label expected');
    const evening: Box = { left: plotWidth * 0.35, top: tops.evening, width: 128, height: labelH };
    const lowest: Box = { left: 30, top: lowestY + 2, width: 72, height: labelH };
    const points = Array.from({ length: 33 }, (_, i) => ({ x: i * 8, y: lowestY - (i % 3) * 4 }));
    const asleep = placeAsleepLabel({ points, tops: { primary: tops.asleep, alternate: tops.asleepAlt }, height: labelH, width: 100, plotWidth, preferred: plotWidth * 0.6, evening, lowest });
    const box: Box = { left: asleep.left, top: asleep.top, width: 100, height: labelH };
    const intersects = (a: Box, b: Box): boolean => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
    expect(intersects(box, evening)).toBe(false);
    expect(intersects(box, lowest)).toBe(false);
    expect(asleep.top).toBeGreaterThan(averageY);
    expect(asleep.top + labelH).toBeLessThanOrEqual(chartH);
  });

  it('keeps the side with the smaller overlap when both sides hit a label', () => {
    const primaryHit: Box = { left: 0, top: 40, width: 256, height: 14 };
    const alternateHit: Box = { left: 0, top: 70, width: 256, height: 6 };
    const asleep = placeAsleepLabel({ points: [], tops: { primary: 40, alternate: 70 }, height: 14, width: 100, plotWidth: 256, preferred: 150, evening: primaryHit, lowest: alternateHit });
    expect(asleep.top).toBe(70);
  });

  it('stays put when its spot is already clear', () => {
    const points = Array.from({ length: 40 }, (_, i) => ({ x: i * 8, y: 20 }));
    expect(clearLabelLeft({ points, top: 62, height: 14, width: 60, plotWidth: 320, preferred: 192, avoid: [] })).toBe(192);
  });

  it('keeps clear of the lowest-point label', () => {
    const points = Array.from({ length: 40 }, (_, i) => ({ x: i * 8, y: 20 }));
    const left = clearLabelLeft({ points, top: 62, height: 14, width: 60, plotWidth: 320, preferred: 192, avoid: [{ left: 170, top: 60, width: 72, height: 14 }] });
    expect(left + 60 <= 170 || left >= 242).toBe(true);
  });

  it('sits on a pill in the card colour so the line never crosses the text', async () => {
    const { days, day, onset } = nightDays(62, 14);
    const heartRateBetween = async () => [
      { t: onset, hr: 60 },
      { t: onset + 600, hr: 50 },
    ];
    await render(withAppData(<NightHeartRateCard day={day} />, 'en', { days, heartRateBetween }));
    await waitFor(() => expect(screen.getByTestId('hr-min')).toBeTruthy());
    await layout();
    const cardColour = StyleSheet.flatten(screen.getByTestId('card-hr').props.style).backgroundColor;
    expect(cardColour).toBeDefined();
    expect(screen.getByTestId('hr-line-asleep')).toHaveStyle({ backgroundColor: cardColour });
  });
});

describe('NightHeartRateCard stat row', () => {
  it('gives all four cells the same label box so every value sits on one line', async () => {
    const { days, day, onset } = nightDays(62, 14);
    const heartRateBetween = async () => [
      { t: onset, hr: 60 },
      { t: onset + 600, hr: 50 },
    ];
    await render(withAppData(<NightHeartRateCard day={day} />, 'en', { days, heartRateBetween }));
    await waitFor(() => expect(screen.getByTestId('hr-min')).toBeTruthy());
    const cells = ['lowest', 'average', 'highest', 'dip'].map((cell) => screen.getByTestId(`hr-stat-${cell}-label`));
    const styles = cells.map((cell) => JSON.stringify(StyleSheet.flatten(cell.props.style)));
    expect(new Set(styles).size).toBe(1);
    expect(within(screen.getByTestId('hr-stat-dip-label')).getByTestId('hr-stat-dip-name')).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByTestId('hr-stat-dip-name').props.style).minHeight).toBeUndefined();
    await fireEvent.press(screen.getByTestId('hr-stat-dip-name'));
    expect(screen.getByTestId('about-sheet')).toBeTruthy();
  });

  it('keeps a 48 dp touch target on the dip name without growing its label box', async () => {
    const { days, day, onset } = nightDays(62, 14);
    const heartRateBetween = async () => [
      { t: onset, hr: 60 },
      { t: onset + 600, hr: 50 },
    ];
    await render(withAppData(<NightHeartRateCard day={day} />, 'en', { days, heartRateBetween }));
    await waitFor(() => expect(screen.getByTestId('hr-min')).toBeTruthy());
    const name = screen.getByTestId('hr-stat-dip-name');
    const slop = name.props.hitSlop as { top: number; bottom: number; left: number; right: number };
    const lineH = 14;
    const gapToValue = 4;
    expect(lineH + slop.top + Math.min(slop.bottom, gapToValue)).toBeGreaterThanOrEqual(48);
    expect(StyleSheet.flatten(name.props.style).minHeight).toBeUndefined();
  });

  it('puts a missing dip on the same line as the other values', async () => {
    const { days, day, onset } = nightDays(null, null);
    const heartRateBetween = async () => [
      { t: onset, hr: 55 },
      { t: onset + 600, hr: 50 },
    ];
    await render(withAppData(<NightHeartRateCard day={day} />, 'en', { days, heartRateBetween }));
    await waitFor(() => expect(screen.getByTestId('hr-min')).toBeTruthy());
    const boxes = ['lowest', 'average', 'highest', 'dip'].map((cell) => JSON.stringify(StyleSheet.flatten(screen.getByTestId(`hr-stat-${cell}-value`).props.style)));
    expect(new Set(boxes).size).toBe(1);
    const why = screen.getByTestId('hr-stat-dip-why');
    expect(within(screen.getByTestId('hr-stat-dip-value')).getByTestId('hr-stat-dip-why')).toBeTruthy();
    expect(screen.getByTestId('hr-stat-dip-value')).toHaveStyle({ justifyContent: 'flex-start' });
    expect(why).toHaveStyle({ minHeight: 44, justifyContent: 'flex-start' });
    await fireEvent.press(why);
    expect(screen.getByTestId('why-sheet')).toBeTruthy();
  });
});
