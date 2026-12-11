import { render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import type { Language } from '@/data/types';
import { DIAL_PALETTE, MonthDials, RUN_DIAL_PALETTE } from '@/ui/lookBack/MonthDials';
import { KindBar, StoryBars, StoryDots, StoryLine, chartPalette } from '@/ui/lookBack/StoryCharts';
import { darkColors } from '@/ui/theme';

import { fullStory, shortStory } from './support/lookBackStories';
import { withAppData } from './support/appData';

async function renderDials(story = fullStory(), variant: 'plain' | 'run' = 'plain', language: Language = 'en') {
  const palette = variant === 'run' ? RUN_DIAL_PALETTE : DIAL_PALETTE;
  await render(withAppData(<MonthDials dials={story.dials} palette={palette} variant={variant} size={48} testID="dial" />, language));
}

describe('month dials', () => {
  it('draws one gap mark per missing day and no number for an empty month', async () => {
    await renderDials();
    expect(screen.getAllByTestId('dial-9-gap')).toHaveLength(1);
    expect(screen.getAllByTestId('dial-5-gap')).toHaveLength(7);
    expect(screen.getByTestId('dial-9-number')).toHaveTextContent('29');
  });

  it('shows no number for a month with nothing measured', async () => {
    await renderDials(shortStory());
    expect(screen.queryByTestId('dial-1-number')).toBeNull();
    expect(screen.queryByTestId('dial-1-day')).toBeNull();
    expect(screen.getByTestId('dial-12-number')).toHaveTextContent('25');
    expect(screen.getAllByTestId('dial-12-day')).toHaveLength(25);
    expect(screen.getAllByTestId('dial-12-gap')).toHaveLength(1);
  });

  it('draws one arc for each measured day', async () => {
    await renderDials();
    expect(screen.getAllByTestId('dial-1-day')).toHaveLength(29);
    expect(screen.getAllByTestId('dial-7-day')).toHaveLength(31);
  });

  it('marks the run days in the run version', async () => {
    await renderDials(fullStory(), 'run');
    expect(screen.getAllByTestId('dial-7-run')).toHaveLength(31);
    expect(screen.getAllByTestId('dial-6-run')).toHaveLength(29);
    expect(screen.getAllByTestId('dial-9-run')).toHaveLength(5);
    expect(screen.queryByTestId('dial-3-run')).toBeNull();
    expect(screen.getAllByTestId('dial-9-day')).toHaveLength(24);
  });

  it('leaves out the run marks in the plain version', async () => {
    await renderDials();
    expect(screen.queryByTestId('dial-7-run')).toBeNull();
  });

  it('labels the month dials in words', async () => {
    await renderDials();
    expect(screen.getByTestId('dial')).toHaveProp('accessibilityLabel', expect.stringContaining('January 29'));
    expect(screen.getByTestId('dial')).toHaveProp('accessibilityLabel', expect.stringContaining('December 26'));
  });

  it('says the run length in the run legend and label', async () => {
    await renderDials(fullStory(), 'run');
    expect(screen.getByText('Orange: your 96 days in a row')).toBeOnTheScreen();
    expect(screen.getByTestId('dial')).toHaveProp('accessibilityLabel', expect.stringContaining('96 days in a row'));
  });

  it('names the months in Dutch', async () => {
    await renderDials(fullStory(), 'plain', 'nl');
    expect(screen.getByText('Mrt')).toBeOnTheScreen();
    expect(screen.getByText('Dagen gemeten per maand')).toBeOnTheScreen();
  });

  it('uses only colours of the dark theme', () => {
    const palettes = [DIAL_PALETTE, RUN_DIAL_PALETTE, chartPalette(darkColors.metric.sleep)];
    for (const palette of palettes) for (const colour of collectColours(palette)) expect(collectColours(darkColors)).toContain(colour);
  });
});

function collectColours(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (typeof value !== 'object' || value === null) return [];
  return Object.values(value).flatMap(collectColours);
}

const PALETTE = chartPalette(darkColors.metric.sleep);

async function renderChart(chart: ReactElement) {
  await render(withAppData(chart));
}

describe('story charts', () => {
  it('draws a bar for every month and labels the highest one', async () => {
    await renderChart(<StoryBars values={[25_000, 26_000, null, 27_000]} labels={['J', 'F', 'M', 'A']} highlight={3} highlightLabel="7:34" palette={PALETTE} label="Hours asleep each month" />);
    expect(screen.getAllByTestId(/^story-bar-\d+$/)).toHaveLength(3);
    expect(screen.getByText('7:34')).toBeOnTheScreen();
    expect(screen.getByText('M')).toBeOnTheScreen();
    expect(screen.getByLabelText('Hours asleep each month')).toBeOnTheScreen();
  });

  it('draws bar heights in proportion', async () => {
    await renderChart(<StoryBars values={[50, 100]} labels={['J', 'F']} highlight={null} highlightLabel="" palette={PALETTE} label="Bars" />);
    expect(screen.getByTestId('story-bar-0')).toHaveStyle({ height: '50%' });
    expect(screen.getByTestId('story-bar-1')).toHaveStyle({ height: '100%' });
  });

  it('labels the ends of a line and its peak', async () => {
    await renderChart(<StoryLine values={[54, 55, 58, 61]} endLabels={{ first: '54', last: '61' }} peak={null} palette={PALETTE} label="HRV from 54 to 61" axis={['Jan', 'Dec']} width={300} height={100} />);
    expect(screen.getByText('54')).toBeOnTheScreen();
    expect(screen.getByText('61')).toBeOnTheScreen();
    expect(screen.getByText('Jan')).toBeOnTheScreen();
    expect(screen.getByText('Dec')).toBeOnTheScreen();
    expect(screen.getByLabelText('HRV from 54 to 61')).toBeOnTheScreen();
  });

  it('puts the end dots of a line on the end of its path', async () => {
    await renderChart(<StoryLine values={[54, 55, 58, 61]} endLabels={{ first: '54', last: '61' }} peak={null} palette={PALETTE} label="Line" width={300} height={100} />);
    const path = String(screen.getByTestId('story-line-path').props.d);
    const numbers = path.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
    const first = screen.getByTestId('story-line-first');
    const last = screen.getByTestId('story-line-last');
    expect([Number(first.props.cx), Number(first.props.cy)]).toEqual([numbers[0], numbers[1]]);
    expect([Number(last.props.cx), Number(last.props.cy)]).toEqual([numbers[numbers.length - 2], numbers[numbers.length - 1]]);
  });

  it('marks the peak of a line with its value', async () => {
    await renderChart(<StoryLine values={[4, 6, 17, 5, 3]} endLabels={null} peak={{ index: 2, label: '81' }} palette={PALETTE} label="Load" width={300} height={100} />);
    expect(screen.getByText('81')).toBeOnTheScreen();
    expect(screen.getByTestId('story-line-peak')).toBeOnTheScreen();
  });

  it('draws one dot for each bedtime', async () => {
    const points = [
      { day: '2026-01-02', fromNoonMin: 690 },
      { day: '2026-06-02', fromNoonMin: 700 },
      { day: '2026-12-02', fromNoonMin: 675 },
    ];
    await renderChart(<StoryDots points={points} palette={PALETTE} label="Bedtimes" axis={['Jan', 'Dec']} width={300} height={100} />);
    expect(screen.getAllByTestId('story-dot')).toHaveLength(3);
    expect(screen.getByText('Jan')).toBeOnTheScreen();
    expect(screen.getByText('23:00')).toBeOnTheScreen();
  });

  it('splits the training time into segments in proportion', async () => {
    await renderChart(
      <KindBar
        kinds={[
          { kind: 'strength', seconds: 7_200 },
          { kind: 'running', seconds: 3_600 },
        ]}
        palette={PALETTE}
        label="Time per kind"
      />,
    );
    expect(screen.getByTestId('story-kind-0')).toHaveStyle({ flexGrow: 7_200 });
    expect(screen.getByTestId('story-kind-1')).toHaveStyle({ flexGrow: 3_600 });
    expect(screen.getByLabelText('Time per kind')).toBeOnTheScreen();
  });
});
