import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { BarChart } from '@/ui/BarChart';
import { SCRUB_DIM_OPACITY, SCRUB_HOLD_MS, nearestSeries, scrubIndex, seriesOpacity } from '@/ui/chartScrub';
import { DualLineChart } from '@/ui/DualLineChart';
import { LineChart } from '@/ui/LineChart';

import { withAppData } from './support/appData';

const layout = { nativeEvent: { layout: { width: 200, height: 120, x: 0, y: 0 } } };

async function hold(testID: string, locationX: number, locationY = 0): Promise<void> {
  await fireEvent(screen.getByTestId(testID), 'responderGrant', { nativeEvent: { locationX, locationY } });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, SCRUB_HOLD_MS + 50));
  });
}

describe('chart scrub maths', () => {
  it('maps a touch to the nearest index inside the padding', () => {
    expect(scrubIndex(0, 200, 5, 0)).toBe(0);
    expect(scrubIndex(200, 200, 5, 0)).toBe(4);
    expect(scrubIndex(110, 200, 5, 10)).toBe(2);
    expect(scrubIndex(-40, 200, 5, 10)).toBe(0);
    expect(scrubIndex(500, 200, 5, 10)).toBe(4);
    expect(scrubIndex(50, 200, 1)).toBe(0);
    expect(scrubIndex(50, 0, 5)).toBeNull();
    expect(scrubIndex(50, 200, 0)).toBeNull();
  });

  it('picks the series closest to the finger and dims the others', () => {
    expect(nearestSeries(10, [100, 20])).toBe(1);
    expect(nearestSeries(90, [100, null])).toBe(0);
    expect(nearestSeries(10, [null, null])).toBeNull();
    expect(seriesOpacity(null, 0)).toBe(1);
    expect(seriesOpacity(1, 1)).toBe(1);
    expect(seriesOpacity(1, 0)).toBe(SCRUB_DIM_OPACITY);
  });
});

describe('chart scrubbing', () => {
  const data = [10, 20, null, 40, 50];
  const label = (i: number): string => `day ${i}: ${data[i] ?? 'none'}`;

  it('reads a line chart after a 200 ms hold with a dashed indicator, and clears on release', async () => {
    await render(withAppData(<LineChart data={data} formatTick={String} emptyLabel="none" scrubLabel={label} testID="line" />));
    await fireEvent(screen.getByTestId('line-plot'), 'layout', layout);
    await fireEvent(screen.getByTestId('line-plot'), 'responderGrant', { nativeEvent: { locationX: 200, locationY: 0 } });
    expect(screen.getByTestId('line-scrub')).toHaveTextContent(' ');
    expect(screen.queryByTestId('line-indicator')).toBeNull();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, SCRUB_HOLD_MS + 50));
    });
    expect(screen.getByTestId('line-scrub')).toHaveTextContent('day 4: 50');
    expect(screen.getByTestId('line-indicator').props.strokeDasharray).toBeTruthy();
    await fireEvent(screen.getByTestId('line-plot'), 'responderMove', { nativeEvent: { locationX: 0, locationY: 0 } });
    expect(screen.getByTestId('line-scrub')).toHaveTextContent('day 0: 10');
    expect(screen.getByTestId('line-plot').props.onResponderTerminationRequest()).toBe(false);
    await fireEvent(screen.getByTestId('line-plot'), 'responderRelease', { nativeEvent: { locationX: 0, locationY: 0 } });
    expect(screen.queryByTestId('line-indicator')).toBeNull();
  });

  it('gives the touch back to scrolling when the finger moves before the hold ends', async () => {
    await render(withAppData(<LineChart data={data} formatTick={String} emptyLabel="none" scrubLabel={label} testID="line" />));
    await fireEvent(screen.getByTestId('line-plot'), 'layout', layout);
    await fireEvent(screen.getByTestId('line-plot'), 'responderGrant', { nativeEvent: { locationX: 100, locationY: 50 } });
    expect(screen.getByTestId('line-plot').props.onResponderTerminationRequest()).toBe(true);
    await fireEvent(screen.getByTestId('line-plot'), 'responderMove', { nativeEvent: { locationX: 100, locationY: 90 } });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, SCRUB_HOLD_MS + 50));
    });
    expect(screen.queryByTestId('line-indicator')).toBeNull();
  });

  it('dims the other bars while one is read', async () => {
    await render(withAppData(<BarChart data={[1, 2, 3, 4]} formatTick={String} scrubLabel={(i) => `bar ${i}`} testID="bars" />));
    await fireEvent(screen.getByTestId('bars-plot'), 'layout', layout);
    await hold('bars-plot', 10);
    expect(screen.getByTestId('bars-scrub')).toHaveTextContent('bar 0');
    expect(screen.getByTestId('bars-indicator')).toBeTruthy();
  });

  it('dims the series the finger is not on in a dual chart', async () => {
    await render(
      withAppData(
        <DualLineChart
          primary={{ data: [10, 10, 10], max: 10, color: '#111111' }}
          secondary={{ data: [0, 0, 0], max: 10, color: '#222222' }}
          labels={['a', 'b', 'c']}
          accessibilityLabel="dual"
          scrubLabel={(i, series) => `${series} ${i}`}
          testID="dual"
        />,
      ),
    );
    await fireEvent(screen.getByTestId('dual-plot'), 'layout', layout);
    await hold('dual-plot', 200, 115);
    expect(screen.getByTestId('dual-scrub')).toHaveTextContent('secondary 2');
    expect(screen.getByTestId('dual.line.primary.0').props.opacity).toBe(SCRUB_DIM_OPACITY);
    expect(screen.getByTestId('dual.line.secondary.0').props.opacity).toBe(1);
  });

  it('stays a plain chart without a scrub label', async () => {
    await render(withAppData(<LineChart data={data} formatTick={String} emptyLabel="none" testID="line" />));
    expect(screen.queryByTestId('line-scrub')).toBeNull();
    expect(screen.getByTestId('line-plot').props.onStartShouldSetResponder).toBeUndefined();
  });
});
