import { fireEvent, render, screen } from '@testing-library/react-native';

import { LineChart } from '@/ui/LineChart';

import { withAppData } from './support/appData';

async function layOut(): Promise<void> {
  await fireEvent(screen.getByTestId('gaps-plot'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 120 } } });
}

describe('a line chart with gaps', () => {
  it('draws every isolated value as a dot when the series is long', async () => {
    const data = Array.from({ length: 80 }, (_, i) => (i % 2 === 0 ? 40 + (i % 7) : null));
    await render(withAppData(<LineChart testID="gaps" data={data} formatTick={String} emptyLabel="none" />));
    await layOut();
    expect(screen.getAllByTestId('gaps-point')).toHaveLength(40);
  });

  it('draws runs as lines and only lone values as dots', async () => {
    const data = Array.from({ length: 60 }, (_, i) => (i < 20 ? 50 : i === 30 || i === 40 ? 55 : null));
    await render(withAppData(<LineChart testID="gaps" data={data} formatTick={String} emptyLabel="none" />));
    await layOut();
    expect(screen.getAllByTestId('gaps-point')).toHaveLength(2);
  });
});
