import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ComponentProps, ComponentType, ReactElement, ReactNode } from 'react';
import { Animated, StyleSheet } from 'react-native';

import { LOOK_BACK, type LookBackInput } from '@/data/lookBack/types';
import type { Language } from '@/data/types';
import { buildYearStory } from '@/data/lookBack/buildYearStory';
import LookingBackScreen from '@/app/you/looking-back/index';
import StoryScreen from '@/app/you/looking-back/story';
import ProfileScreen from '@/app/you/progress';
import { lookBackRow } from '@/ui/lookBack/rowState';
import { DIAL_PALETTE, MonthDials, RUN_DIAL_PALETTE } from '@/ui/lookBack/MonthDials';

type MonthDialsProps = ComponentProps<typeof MonthDials>;
import { KindBar, StoryBars, StoryDots, StoryLine, chartPalette } from '@/ui/lookBack/StoryCharts';
import { darkColors } from '@/ui/theme';

import { StorySlide } from '@/ui/lookBack/StorySlide';

import { FULL_SLIDES, SHORT_SLIDES, fullStory, shortStory } from './support/lookBackStories';
import { withAppData } from './support/appData';
import ImageScreen from '@/app/you/looking-back/image';
import { defaultUserData } from '@/data/userData';
import { FULL_GAPS, bandDays, importedDays, inputOf, richInput, shortInput } from './support/lookBackData';

const mockPush = jest.fn();
const mockDialRender = jest.fn();
const mockBack = jest.fn();
let mockParams: { year?: string } = {};
let mockInput: LookBackInput | null = null;
let mockReduce: boolean | null = true;

jest.mock('expo-router', () => ({
  router: { push: (href: string) => mockPush(href), back: () => mockBack(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('@/ui/lookBack/MonthDials', () => {
  const actual: { MonthDials: ComponentType<MonthDialsProps> } = jest.requireActual('@/ui/lookBack/MonthDials');
  return {
    ...actual,
    MonthDials: (props: MonthDialsProps) => {
      mockDialRender();
      return <actual.MonthDials {...props} />;
    },
  };
});
jest.mock('@/ui/useReduceMotion', () => ({ useReduceMotionSetting: () => mockReduce }));
jest.mock('@/data/lookBack/useLookBack', () => ({ useLookBack: () => mockInput }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 24, left: 0, right: 0 }) }));

async function renderDials(story = fullStory(), variant: 'plain' | 'run' = 'plain', language: Language = 'en') {
  const palette = variant === 'run' ? RUN_DIAL_PALETTE : DIAL_PALETTE;
  await render(withAppData(<MonthDials dials={story.dials} palette={palette} variant={variant} size={DIAL_SIZE} testID="dial" />, language));
}

const DIAL_SIZE = 48;

interface Arc {
  from: number;
  to: number;
}

function arcsOf(id: string): Arc[] {
  const centre = DIAL_SIZE / 2;
  const degrees = (x: number, y: number): number => (((Math.atan2(x - centre, centre - y) * 180) / Math.PI) + 360) % 360;
  return screen
    .getAllByTestId(id)
    .map((node) => (String(node.props.d).match(/-?\d+(\.\d+)?/g) ?? []).map(Number))
    .map((n) => {
      const from = degrees(n[0] ?? 0, n[1] ?? 0);
      const to = degrees(n[7] ?? 0, n[8] ?? 0);
      return { from, to: to <= from ? to + 360 : to };
    })
    .sort((a, b) => a.from - b.from);
}

function covered(arcs: readonly Arc[]): number {
  return arcs.reduce((sum, arc) => sum + (arc.to - arc.from), 0);
}

describe('month dials', () => {
  it('leaves a missing day as bare track and gives an empty month no number', async () => {
    await renderDials();
    expect(screen.queryByTestId('dial-9-gap')).toBeNull();
    expect(screen.queryByTestId('dial-5-gap')).toBeNull();
    expect(screen.getByTestId('dial-9-number')).toHaveTextContent('29');
  });

  it('shows no number for a month with nothing measured', async () => {
    await renderDials(shortStory());
    expect(screen.queryByTestId('dial-1-number')).toBeNull();
    expect(screen.queryByTestId('dial-1-day')).toBeNull();
    expect(screen.getByTestId('dial-12-number')).toHaveTextContent('25');
    const step = 360 / 31;
    const arcs = arcsOf('dial-12-day');
    expect(covered(arcs)).toBeGreaterThan(25 * step - 4.1);
    expect(covered(arcs)).toBeLessThanOrEqual(25 * step);
  });

  it('places a part month from its first counted day', async () => {
    const dial = { month: 12, days: 31, counted: 15, from: 6, measured: 15, gaps: [], run: [] };
    await render(withAppData(<MonthDials dials={[dial]} palette={DIAL_PALETTE} variant="plain" size={DIAL_SIZE} testID="dial" />));
    const arcs = arcsOf('dial-12-day');
    expect(arcs[0]?.from).toBeCloseTo((5 * 360) / 31, 0);
    expect(arcs[arcs.length - 1]?.to).toBeCloseTo((20 * 360) / 31, 0);
    expect(covered(arcs)).toBeCloseTo((15 * 360) / 31, 0);
  });

  it('draws an unbroken month as one ring cut at 180 degrees', async () => {
    await renderDials();
    const arcs = arcsOf('dial-7-day');
    expect(arcs).toHaveLength(2);
    expect(covered(arcs)).toBeCloseTo(360, 0);
    expect(arcs[0]?.from).toBeCloseTo(0, 0);
  });

  it('splits a month into two segments at a missing day, with a small gap each side', async () => {
    const dial = { month: 5, days: 31, counted: 31, from: 1, measured: 30, gaps: [16], run: [] };
    await render(withAppData(<MonthDials dials={[dial]} palette={DIAL_PALETTE} variant="plain" size={DIAL_SIZE} testID="dial" />));
    const step = 360 / 31;
    const arcs = arcsOf('dial-5-day');
    expect(arcs).toHaveLength(2);
    expect(arcs[0]?.from).toBeCloseTo(0, 0);
    expect(arcs[0]?.to).toBeCloseTo(15 * step - 2, 0);
    expect(arcs[1]?.from).toBeCloseTo(16 * step + 2, 0);
    expect(arcs[1]?.to).toBeCloseTo(360, 0);
  });

  it('draws the run arcs over exactly the days of the run', async () => {
    const dial = { month: 9, days: 30, counted: 30, from: 1, measured: 30, gaps: [], run: [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20] };
    await render(withAppData(<MonthDials dials={[dial]} palette={RUN_DIAL_PALETTE} variant="run" size={DIAL_SIZE} testID="dial" />));
    const step = 12;
    const arcs = arcsOf('dial-9-run');
    expect(arcs[0]?.from).toBeCloseTo(9 * step, 0);
    expect(arcs[arcs.length - 1]?.to).toBeCloseTo(20 * step, 0);
    expect(covered(arcs)).toBeCloseTo(11 * step, 0);
    expect(covered(arcsOf('dial-9-day'))).toBeCloseTo(360, 0);
  });

  it('marks the run days in the run version', async () => {
    await renderDials(fullStory(), 'run');
    expect(covered(arcsOf('dial-7-run'))).toBeCloseTo(360, 0);
    expect(screen.queryByTestId('dial-3-run')).toBeNull();
    expect(covered(arcsOf('dial-9-run'))).toBeLessThan(5 * 12.1);
    expect(covered(arcsOf('dial-9-run'))).toBeGreaterThan(5 * 12 - 4.1);
  });

  it('draws plain paths when the dials are shown finished', async () => {
    await renderDials();
    for (const node of screen.getAllByTestId(/^dial-\d+-day$/)) expect(node.props.strokeDasharray).toBeUndefined();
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

  it.each([['Jan'], ['Dec']])('keeps the axis label %s on one line at its own width', async (name) => {
    await renderChart(<StoryLine values={[54, 55, 58, 61]} endLabels={null} peak={null} palette={PALETTE} label="Line" axis={['Jan', 'Dec']} width={300} height={100} />);
    const label = screen.getByText(name);
    expect(label.props.numberOfLines).toBe(1);
    expect(StyleSheet.flatten(label.props.style).flexShrink).toBe(0);
  });

  it('keeps the first and last day labels under the bars on one line, at the edges', async () => {
    await renderChart(<StoryBars values={[25_000, 26_000, 27_000, 24_000, 23_000]} labels={['22', '', '', '', '28']} highlight={null} highlightLabel="" palette={PALETTE} label="Nights" />);
    const first = StyleSheet.flatten(screen.getByText('22').props.style);
    const last = StyleSheet.flatten(screen.getByText('28').props.style);
    expect(screen.getByText('22').props.numberOfLines).toBe(1);
    expect(first.flexShrink).toBe(0);
    expect(first.textAlign).toBe('left');
    expect(last.textAlign).toBe('right');
    expect(first.width).toBeGreaterThanOrEqual(32);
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

async function layoutPicture(height = 220): Promise<void> {
  await fireEvent(screen.getByTestId('story-visual'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 328, height } } });
}

describe('story slide', () => {
  const noop = (): void => undefined;

  async function renderSlide(kind: string, short = false, language: Language = 'en', onClose = noop, onRestart = noop) {
    const story = short ? shortStory() : fullStory();
    const slide = story.slides.find((s) => s.kind === kind);
    if (slide === undefined) throw new Error(`no ${kind}`);
    await render(withAppData(<StorySlide slide={slide} story={story} today="2026-12-31" index={2} count={story.slides.length} onClose={onClose} onRestart={onRestart} />, language));
    await layoutPicture();
  }

  it.each([...FULL_SLIDES.map((s) => [s.kind, false] as const), ...SHORT_SLIDES.filter((s) => !FULL_SLIDES.some((f) => f.kind === s.kind)).map((s) => [s.kind, true] as const)])('draws the %s slide', async (kind, short) => {
    await renderSlide(kind, short);
    expect(screen.getByTestId('story-headline')).toBeOnTheScreen();
    expect(screen.getByTestId('story-number')).toBeOnTheScreen();
    expect(screen.getByTestId('story-visual')).toBeOnTheScreen();
  });

  it('shows the kicker, number, sub and sheet text of the sleep slide', async () => {
    await renderSlide('sleep');
    expect(screen.getByTestId('story-kicker')).toHaveTextContent('Sleep');
    expect(screen.getByTestId('story-number')).toHaveTextContent('2,390');
    expect(screen.getByTestId('story-sub')).toHaveTextContent('hours asleep');
    expect(screen.getByTestId('story-headline')).toHaveTextContent('About seven hours a night.');
    expect(screen.getByTestId('story-body')).toHaveTextContent('Your average night was 7 h 10. April was your longest month.');
    expect(screen.getByTestId('story-footnote')).toHaveTextContent('From 334 nights. Naps are not counted here.');
  });

  it('keeps the big number at 112 and off the system text size', async () => {
    await renderSlide('sleep');
    const number = screen.getByTestId('story-number');
    expect(number).toHaveStyle({ fontSize: 112 });
    expect(number).toHaveProp('maxFontSizeMultiplier', 1);
  });

  it('is always dark', async () => {
    await renderSlide('sleep');
    expect(screen.getByTestId('story-number')).toHaveStyle({ color: darkColors.text });
    expect(screen.getByTestId('story-body')).toHaveStyle({ color: darkColors.textSoft });
    expect(screen.getByTestId('story-slide-sleep')).toHaveStyle({ backgroundColor: darkColors.background });
  });

  it('says where it is in the story', async () => {
    await renderSlide('sleep');
    expect(screen.getByLabelText('Slide 3 of 12')).toBeOnTheScreen();
  });

  it('describes its picture in words', async () => {
    await renderSlide('sleep');
    expect(screen.getByLabelText('Average sleep for each month. The longest was April, at 7:34.')).toBeOnTheScreen();
  });

  it('closes from the cross', async () => {
    const onClose = jest.fn();
    await renderSlide('sleep', false, 'en', onClose);
    await fireEvent.press(screen.getByLabelText('Close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('offers watch again and done on the close slide', async () => {
    const onClose = jest.fn();
    const onRestart = jest.fn();
    await renderSlide('close', false, 'en', onClose, onRestart);
    await fireEvent.press(screen.getByText('Watch again'));
    await fireEvent.press(screen.getByText('Done'));
    expect(onRestart).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('story-number')).toHaveTextContent('2026');
  });

  it('gives the cross a 48 dp touch target', async () => {
    await renderSlide('sleep');
    const style = StyleSheet.flatten(screen.getByTestId('story-close').props.style);
    expect(style).toMatchObject({ width: 48, height: 48 });
  });

  it('offers no buttons below an ordinary slide', async () => {
    await renderSlide('sleep');
    expect(screen.queryByTestId('story-again')).toBeNull();
    expect(screen.queryByTestId('story-done')).toBeNull();
  });

  it('opens the day of a record from its row', async () => {
    mockPush.mockClear();
    await renderSlide('records');
    expect(screen.getByText('Longest ride')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('story-record-0'));
    expect(mockPush).toHaveBeenCalledWith('/day/2026-08-14');
  });

  it('lists the training kinds with floored hours', async () => {
    await renderSlide('training');
    expect(screen.getByText('71 h')).toBeOnTheScreen();
    expect(screen.getByText('Padel')).toBeOnTheScreen();
  });

  it('shows the compare table with both years', async () => {
    await renderSlide('compare');
    expect(screen.getByText('2025')).toBeOnTheScreen();
    expect(screen.getByTestId('story-table-0-earlier')).toHaveTextContent('2:57');
    expect(screen.getByTestId('story-table-0-current')).toHaveTextContent('4:04');
  });

  it('shows the weekly table of a short story', async () => {
    await renderSlide('weeks', true);
    expect(screen.getByText('Week 1')).toBeOnTheScreen();
    expect(screen.getByTestId('story-table-2-current')).toHaveTextContent('6,400');
  });

  it('writes the slide in Dutch', async () => {
    await renderSlide('opening', false, 'nl');
    expect(screen.getByTestId('story-headline')).toHaveTextContent('Jouw jaar, gemeten.');
    expect(screen.getByLabelText('Dia 3 van 12')).toBeOnTheScreen();
  });

  it('draws the run slide with the run dials', async () => {
    await renderSlide('run');
    expect(screen.getAllByTestId('story-dials-7-run').length).toBeLessThanOrEqual(2);
    expect(screen.getAllByTestId('story-dials-7-run').length).toBeGreaterThan(0);
  });

});

function atDate(iso: string): void {
  jest.useFakeTimers({
    now: new Date(`${iso}T12:00:00`),
    advanceTimers: true,
    doNotFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'nextTick', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'performance', 'hrtime'],
  });
}

function touchEvent(startY: number, currentY: number, currentX: number = 100, time: number = 2) {
  const touch = { touchActive: true, startPageX: 100, startPageY: startY, startTimeStamp: 1, currentPageX: currentX, currentPageY: currentY, currentTimeStamp: time, previousPageX: 100, previousPageY: startY, previousTimeStamp: 1 };
  return { nativeEvent: { identifier: 0, pageX: currentX, pageY: currentY, touches: [], changedTouches: [], timestamp: time }, touchHistory: { indexOfSingleActiveTouch: 0, mostRecentTimeStamp: time, numberActiveTouches: 1, touchBank: [touch] } };
}

describe('story pager', () => {
  beforeEach(() => {
    mockBack.mockClear();
    mockParams = { year: '2026' };
    mockInput = inputOf({ days: bandDays('2026-01-01', '2026-12-31', { gaps: FULL_GAPS }) });
    atDate('2027-01-02');
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  async function renderStory(language: Language = 'en') {
    await render(withAppData(<StoryScreen />, language));
  }

  function slideLabel(): string {
    return String(screen.getByTestId('story-progress').props.accessibilityLabel);
  }

  const right = { nativeEvent: { pageX: 600 } };
  const left = { nativeEvent: { pageX: 20 } };

  it('goes on with a tap on the right and back with a tap on the left', async () => {
    await renderStory();
    expect(slideLabel()).toMatch(/^Slide 1 of /);
    await fireEvent.press(screen.getByTestId('story-tap'), right);
    expect(slideLabel()).toMatch(/^Slide 2 of /);
    await fireEvent.press(screen.getByTestId('story-tap'), left);
    expect(slideLabel()).toMatch(/^Slide 1 of /);
  });

  it('goes neither before the first slide nor past the last', async () => {
    await renderStory();
    await fireEvent.press(screen.getByTestId('story-tap'), left);
    expect(slideLabel()).toMatch(/^Slide 1 of /);
    const count = Number(/of (\d+)$/.exec(slideLabel())?.[1]);
    for (let i = 0; i < count + 3; i++) await fireEvent.press(screen.getByTestId('story-tap'), right);
    expect(slideLabel()).toBe(`Slide ${count} of ${count}`);
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('closes with the cross', async () => {
    await renderStory();
    await fireEvent.press(screen.getByLabelText('Close'));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  async function drag(dy: number, dx = 0): Promise<void> {
    const root = screen.getByTestId('story-root');
    const start = touchEvent(100, 100);
    const end = touchEvent(100, 100 + dy, 100 + dx, 3);
    await act(async () => {
      root.props.onMoveShouldSetResponderCapture(start);
      root.props.onResponderGrant(start);
      root.props.onResponderMove(end);
      root.props.onResponderRelease(end);
    });
  }

  it('closes with a swipe down', async () => {
    await renderStory();
    await drag(120);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('keeps going after a short or sideways drag', async () => {
    await renderStory();
    await drag(40);
    await drag(120, 200);
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('restarts from the close slide with Watch again', async () => {
    await renderStory();
    for (let i = 0; i < 30; i++) await fireEvent.press(screen.getByTestId('story-tap'), right);
    await fireEvent.press(screen.getByText('Watch again'));
    expect(slideLabel()).toMatch(/^Slide 1 of /);
  });

  it('moves with the screen reader gestures', async () => {
    await renderStory();
    const progress = screen.getByTestId('story-progress');
    expect(progress).toHaveProp('accessibilityRole', 'adjustable');
    await fireEvent(progress, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(slideLabel()).toMatch(/^Slide 2 of /);
    await fireEvent(progress, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(slideLabel()).toMatch(/^Slide 1 of /);
  });

  it('shows no story for the current year before 27 December', async () => {
    atDate('2026-12-20');
    await renderStory();
    expect(screen.getByText('Not ready yet')).toBeOnTheScreen();
    expect(screen.getByText('Your 2026 story is ready on 27 December')).toBeOnTheScreen();
    expect(screen.queryByTestId('story-progress')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Close'));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('shows the story of the current year from 27 December', async () => {
    atDate('2026-12-27');
    await renderStory();
    expect(screen.getByTestId('story-progress')).toBeOnTheScreen();
  });

  it('says so when a year has too few days for a story', async () => {
    mockInput = inputOf({ days: bandDays('2026-03-01', '2026-03-10') });
    await renderStory();
    expect(screen.getByText('Not ready yet')).toBeOnTheScreen();
    expect(screen.getByText('2026 has too few days measured for a story')).toBeOnTheScreen();
  });

  it('shows a dark waiting screen while the data is made', async () => {
    mockInput = null;
    await renderStory();
    expect(screen.getByTestId('story-root')).toHaveStyle({ backgroundColor: darkColors.background });
    expect(screen.queryByTestId('story-progress')).toBeNull();
    expect(screen.getByLabelText('Close')).toBeOnTheScreen();
  });

  it('writes the not-ready message in Dutch', async () => {
    atDate('2026-12-20');
    await renderStory('nl');
    expect(screen.getByText('Nog niet klaar')).toBeOnTheScreen();
  });
});

describe('looking back row state', () => {
  const full = inputOf({ days: bandDays('2026-01-01', '2026-12-31', { gaps: FULL_GAPS }) }).days;

  it('says when the story will be ready, and that it is ready from 27 December', () => {
    expect(lookBackRow(full, '2026-12-20', true)).toEqual({ kind: 'later', year: 2026 });
    expect(lookBackRow(full, '2026-12-26', true)).toEqual({ kind: 'later', year: 2026 });
    expect(lookBackRow(full, '2026-12-27', true)).toEqual({ kind: 'ready', year: 2026 });
    expect(lookBackRow(full, '2027-01-15', true)).toEqual({ kind: 'ready', year: 2026 });
  });

  it('says a year has too few days from 27 December on', () => {
    const few = inputOf({ days: bandDays('2026-12-01', '2026-12-13') }).days;
    expect(lookBackRow(few, '2026-12-27', true)).toEqual({ kind: 'tooFew', year: 2026 });
    expect(lookBackRow(inputOf({ days: bandDays('2026-12-01', '2026-12-14') }).days, '2026-12-27', true)).toEqual({ kind: 'ready', year: 2026 });
  });

  it('waits for the new year when the old one has too few days in January', () => {
    const few = inputOf({ days: bandDays('2026-12-01', '2026-12-13') }).days;
    expect(lookBackRow(few, '2027-01-15', true)).toEqual({ kind: 'later', year: 2027 });
    expect(lookBackRow(full, '2027-02-01', true)).toEqual({ kind: 'later', year: 2027 });
    expect(lookBackRow([], '2026-05-01', true)).toEqual({ kind: 'later', year: 2026 });
  });
});

describe('row under You', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  type Rendered = ReturnType<typeof screen.toJSON>;

  function idsInOrder(node: Rendered): string[] {
    if (node === null) return [];
    if (Array.isArray(node)) return node.flatMap((child) => idsInOrder(child));
    const own = typeof node.props.testID === 'string' ? [node.props.testID] : [];
    return [...own, ...(node.children ?? []).flatMap((child) => (typeof child === 'string' ? [] : idsInOrder(child)))];
  }

  it('shows the row below Achievements', async () => {
    atDate('2026-12-20');
    await render(withAppData(<ProfileScreen />));
    const ids = idsInOrder(screen.toJSON());
    expect(ids.indexOf('profile-looking-back')).toBeGreaterThan(ids.indexOf('profile-achievements'));
    expect(ids.indexOf('profile-looking-back')).toBeLessThan(ids.indexOf('profile-streak'));
    expect(screen.getByText('Looking back')).toBeOnTheScreen();
  });

  it('says when the story will be ready and opens the page', async () => {
    atDate('2026-12-20');
    await render(withAppData(<ProfileScreen />));
    expect(screen.getByTestId('profile-looking-back')).toHaveTextContent('Your 2026 story is ready on 27 December', { exact: false });
    mockPush.mockClear();
    await fireEvent.press(screen.getByTestId('profile-looking-back'));
    expect(mockPush).toHaveBeenCalledWith('/you/looking-back');
  });

  it('says the story is ready from 27 December', async () => {
    atDate('2026-12-28');
    await render(withAppData(<ProfileScreen />));
    expect(screen.getByTestId('profile-looking-back')).toHaveTextContent('Your 2026 story is ready', { exact: false });
    expect(screen.getByTestId('profile-looking-back')).not.toHaveTextContent('27 December');
  });
});

describe('looking back page', () => {
  const bandYear = bandDays('2026-01-01', '2026-12-31', { gaps: FULL_GAPS });

  beforeEach(() => {
    mockPush.mockClear();
    mockInput = inputOf({ days: [...bandDays('2025-03-01', '2025-12-31'), ...bandYear] });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  async function renderPage(language: Language = 'en') {
    await render(withAppData(<LookingBackScreen />, language));
  }

  it('shows Watch from 27 December and lists earlier years', async () => {
    atDate('2026-12-28');
    await renderPage();
    expect(screen.getByText('Looking back')).toBeOnTheScreen();
    expect(screen.getByTestId('looking-back-year')).toHaveTextContent('2026', { exact: false });
    expect(screen.getByTestId('looking-back-year')).toHaveTextContent(/\d+ slides/);
    expect(screen.getByText('338 days measured. Ready since 27 December, final on 1 January.')).toBeOnTheScreen();
    expect(screen.getByText('Earlier years')).toBeOnTheScreen();
    expect(screen.getByTestId('looking-back-earlier-2025')).toHaveTextContent(/slides · 306 days measured/);
    await fireEvent.press(screen.getByText('Watch'));
    expect(mockPush).toHaveBeenCalledWith('/you/looking-back/story?year=2026');
    await fireEvent.press(screen.getByTestId('looking-back-earlier-2025'));
    expect(mockPush).toHaveBeenCalledWith('/you/looking-back/story?year=2025');
  });

  it('says the story is still counting until the year ends', async () => {
    atDate('2026-12-31');
    await renderPage();
    expect(screen.getByText(/^\d+ days measured\. Ready since 27 December, final on 1 January\.$/)).toBeOnTheScreen();
  });

  it('says the story is final once the year is over', async () => {
    atDate('2027-01-02');
    await renderPage();
    expect(screen.getByText(/^\d+ days measured\. Final since 1 January\.$/)).toBeOnTheScreen();
    expect(screen.getByText('Watch')).toBeOnTheScreen();
  });

  it('says it in Dutch', async () => {
    atDate('2027-01-02');
    await renderPage('nl');
    expect(screen.getByText(/^\d+ dagen gemeten\. Definitief sinds 1 januari\.$/)).toBeOnTheScreen();
  });

  it('shows no Watch before 27 December', async () => {
    atDate('2026-12-20');
    await renderPage();
    expect(screen.queryByText('Watch')).toBeNull();
    expect(screen.getByText(/days measured so far\. Ready on 27 December\./)).toBeOnTheScreen();
    expect(screen.getByText('Earlier years')).toBeOnTheScreen();
  });

  it('draws twelve month dials in the year card', async () => {
    atDate('2026-12-28');
    await renderPage();
    expect(screen.getByText('Days measured each month')).toBeOnTheScreen();
    expect(screen.getAllByTestId('looking-back-dials-7-day').length).toBeGreaterThan(0);
  });

  it('says an earlier year comes from imported history', async () => {
    mockInput = inputOf({ days: bandYear, vendor: importedDays('2025-01-01', '2025-12-31') });
    atDate('2026-12-28');
    await renderPage();
    expect(screen.getByTestId('looking-back-earlier-2025')).toHaveTextContent(/slides · from your imported history/);
  });

  it('says a year has too few days and offers no Watch', async () => {
    mockInput = inputOf({ days: bandDays('2026-12-01', '2026-12-10') });
    atDate('2026-12-28');
    await renderPage();
    expect(screen.getByText('10 days measured. A story needs at least 14.')).toBeOnTheScreen();
    expect(screen.queryByText('Watch')).toBeNull();
    expect(screen.queryByText('Earlier years')).toBeNull();
  });

  it('says "1 day" for a single measured day', async () => {
    mockInput = inputOf({ days: bandDays('2026-12-20', '2026-12-20') });
    atDate('2026-12-20');
    await renderPage();
    expect(screen.getByText('1 day measured so far. Ready on 27 December.')).toBeOnTheScreen();
  });

  it('says "1 dag" for a single measured day in Dutch', async () => {
    mockInput = inputOf({ days: bandDays('2026-12-20', '2026-12-20') });
    atDate('2026-12-20');
    await renderPage('nl');
    expect(screen.getByText('1 dag gemeten tot nu toe. Klaar op 27 december.')).toBeOnTheScreen();
  });

  it('takes the number of days a story needs from the threshold', async () => {
    mockInput = inputOf({ days: bandDays('2026-12-20', '2026-12-20') });
    atDate('2026-12-28');
    await renderPage();
    expect(screen.getByText(`1 day measured. A story needs at least ${LOOK_BACK.minStoryDays}.`)).toBeOnTheScreen();
  });

  it('has no Months section and no month switch', async () => {
    atDate('2026-12-28');
    await renderPage();
    expect(screen.queryByText(/Month/)).toBeNull();
    expect(screen.getAllByRole('switch')).toHaveLength(2);
  });

  it('says the stories are made on this phone', async () => {
    atDate('2026-12-28');
    await renderPage();
    expect(screen.getByText('Stories are made on this phone from your own data, each time you open one. Switching stories off stops the stories and their notification. No data is deleted.')).toBeOnTheScreen();
  });

  it('shows the note while the data is made', async () => {
    mockInput = null;
    atDate('2026-12-28');
    await renderPage();
    expect(screen.queryByText('Watch')).toBeNull();
    expect(screen.getByText(/Stories are made on this phone/)).toBeOnTheScreen();
  });

  it('writes the page in Dutch', async () => {
    atDate('2026-12-28');
    await renderPage('nl');
    expect(screen.getByText('Eerdere jaren')).toBeOnTheScreen();
    expect(screen.getByText('Bekijk')).toBeOnTheScreen();
  });
});

describe('one today for the story screen', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('writes a short story as running from the today it is given, whatever the device clock says', async () => {
    atDate('2026-12-23');
    const story = buildYearStory(inputOf({ days: bandDays('2026-12-06', '2026-12-20') }), 2026, '2026-12-20');
    const close = story?.slides.find((slide) => slide.kind === 'close');
    if (story === null || close === undefined) throw new Error('no short story');
    await render(withAppData(<StorySlide slide={close} story={story} today="2026-12-20" index={4} count={story.slides.length} onClose={jest.fn()} onRestart={jest.fn()} />));
    expect(screen.getByTestId('story-headline')).toHaveTextContent('15 days so far.');
  });
});

describe('story dials on the pager', () => {
  beforeEach(() => {
    mockDialRender.mockClear();
    mockParams = { year: '2026' };
    mockInput = inputOf({ days: bandDays('2026-01-01', '2026-12-31', { gaps: FULL_GAPS }) });
    atDate('2027-01-02');
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('does not build the dials before the picture has a height', async () => {
    await render(withAppData(<StoryScreen />));
    expect(mockDialRender).not.toHaveBeenCalled();
    expect(screen.queryByTestId('story-dials')).toBeNull();
    await layoutPicture();
    expect(screen.getByTestId('story-dials')).toBeOnTheScreen();
  });

  it('keeps the dials as they are while the story is held and released', async () => {
    await render(withAppData(<StoryScreen />));
    await layoutPicture();
    const built = mockDialRender.mock.calls.length;
    expect(built).toBeGreaterThan(0);
    await fireEvent(screen.getByTestId('story-tap'), 'longPress');
    await fireEvent(screen.getByTestId('story-tap'), 'pressOut');
    expect(mockDialRender).toHaveBeenCalledTimes(built);
  });
});

type Rendered = ReturnType<typeof screen.toJSON>;

function textsOf(node: Rendered): string[] {
  if (node === null) return [];
  if (Array.isArray(node)) return node.flatMap((child) => textsOf(child));
  const label = typeof node.props.accessibilityLabel === 'string' ? [node.props.accessibilityLabel] : [];
  return [...label, ...(node.children ?? []).flatMap((child) => (typeof child === 'string' ? [child] : textsOf(child)))];
}

describe('real stories through the slides', () => {
  const FULL_KINDS = ['opening', 'sleep', 'bedtime', 'training', 'strength', 'load', 'hrv', 'otherWay', 'run', 'records', 'compare', 'close'];
  const SHORT_KINDS = ['shortOpening', 'nights', 'weeks', 'sessions', 'close'];

  afterEach(() => {
    jest.useRealTimers();
  });

  const cases = [
    { name: 'full', input: richInput(), today: '2027-01-02', kinds: FULL_KINDS },
    { name: 'short', input: shortInput(), today: '2026-12-26', kinds: SHORT_KINDS },
  ];

  it.each(cases)('builds every slide of the $name story the data can make', ({ input, today, kinds }) => {
    const story = buildYearStory(input, 2026, today);
    expect(story?.slides.map((slide) => slide.kind)).toEqual(kinds);
  });

  it.each(cases.flatMap((c) => (['en', 'nl'] as const).map((language) => ({ ...c, language }))))('draws every slide of the $name story in $language with no missing value or placeholder', async ({ input, today, kinds, language }) => {
    atDate(today);
    const story = buildYearStory(input, 2026, today);
    if (story === null) throw new Error('no story');
    for (const [index, slide] of story.slides.entries()) {
      const view = await render(withAppData(<StorySlide slide={slide} story={story} today={today} index={index} count={story.slides.length} onClose={jest.fn()} onRestart={jest.fn()} />, language));
      await layoutPicture();
      expect(screen.getByTestId(`story-slide-${slide.kind}`)).toBeOnTheScreen();
      const texts = textsOf(screen.toJSON());
      expect(texts.length).toBeGreaterThan(5);
      for (const text of texts) expect(text).not.toMatch(/undefined|NaN|[{}]/);
      await view.unmount();
    }
    expect(story.slides.map((slide) => slide.kind)).toEqual(kinds);
  });
});

describe('story pager with motion on', () => {
  const timings: Array<{ start: jest.SpyInstance; stop: jest.SpyInstance }> = [];

  beforeEach(() => {
    mockReduce = false;
    timings.length = 0;
    mockParams = { year: '2026' };
    mockInput = richInput();
    atDate('2027-01-02');
    const real = Animated.timing;
    jest.spyOn(Animated, 'timing').mockImplementation((value, config) => {
      const animation = real(value, config);
      timings.push({ start: jest.spyOn(animation, 'start'), stop: jest.spyOn(animation, 'stop') });
      return animation;
    });
  });

  afterEach(() => {
    mockReduce = true;
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  const right = { nativeEvent: { pageX: 600 } };

  function started(): number {
    return timings.filter((timing) => timing.start.mock.calls.length > 0).length;
  }

  it('starts the first slide moving and starts it again on the next slide', async () => {
    await render(withAppData(<StoryScreen />));
    expect(started()).toBe(1);
    await fireEvent.press(screen.getByTestId('story-tap'), right);
    expect(started()).toBe(2);
    expect(timings[0]?.stop).toHaveBeenCalled();
  });

  it('stops the motion while the story is held and starts it again on release', async () => {
    await render(withAppData(<StoryScreen />));
    const before = started();
    await fireEvent(screen.getByTestId('story-tap'), 'longPress');
    expect(started()).toBe(before);
    expect(timings[before - 1]?.stop).toHaveBeenCalled();
    await fireEvent(screen.getByTestId('story-tap'), 'pressOut');
    expect(started()).toBe(before + 1);
  });
});

describe('story route edges', () => {
  beforeEach(() => {
    mockReduce = true;
    mockInput = richInput();
    atDate('2027-01-02');
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it.each([{ year: undefined }, { year: 'abc' }, { year: '20x6' }, { year: '' }])('shows the current year as not ready when the year is $year', async (params) => {
    mockParams = params;
    await render(withAppData(<StoryScreen />));
    expect(screen.getByText('Not ready yet')).toBeOnTheScreen();
    expect(screen.getByText('Your 2027 story is ready on 27 December')).toBeOnTheScreen();
    expect(screen.getByLabelText('Close')).toBeOnTheScreen();
  });

  it('says a year with no story has too few days', async () => {
    mockParams = { year: '2024' };
    await render(withAppData(<StoryScreen />));
    expect(screen.getByText('2024 has too few days measured for a story')).toBeOnTheScreen();
  });

  it('says a year that has not started is not ready', async () => {
    mockParams = { year: '2030' };
    await render(withAppData(<StoryScreen />));
    expect(screen.getByText('Not ready yet')).toBeOnTheScreen();
  });
});

describe('the switches and the off state', () => {
  const bandYear = bandDays('2026-01-01', '2026-12-31', { gaps: FULL_GAPS });
  const OFF = { ...defaultUserData(), yearStory: false };
  const ON_NOTIFIED = { ...defaultUserData(), notifications: { ...defaultUserData().notifications, enabled: true } };

  beforeEach(() => {
    mockPush.mockClear();
    mockBack.mockClear();
    mockParams = {};
    mockInput = inputOf({ days: [...bandDays('2025-03-01', '2025-12-31'), ...bandYear] });
    atDate('2026-12-28');
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('gives an off row when the year story is off', () => {
    const days = inputOf({ days: bandYear }).days;
    expect(lookBackRow(days, '2026-12-28', false)).toEqual({ kind: 'off', year: 2026 });
    expect(lookBackRow(days, '2026-12-28', true)).toEqual({ kind: 'ready', year: 2026 });
  });

  it.each([
    ['2026-12-28', 'en', 'Ready on 27 December'],
    ['2027-01-15', 'en', 'Ready on 27 December'],
    ['2027-01-15', 'nl', 'Klaar op 27 december'],
  ] as const)('gives the year story switch the sub line without a year on %s (%s)', async (date, language, line) => {
    atDate(date);
    await render(withAppData(<LookingBackScreen />, language, { userData: ON_NOTIFIED }));
    expect(screen.getByText(line)).toBeOnTheScreen();
  });

  it('shows a Settings group with both switches and the new note', async () => {
    await render(withAppData(<LookingBackScreen />, 'en', { userData: ON_NOTIFIED }));
    expect(screen.getByText('Settings')).toBeOnTheScreen();
    expect(screen.getByText('Year story')).toBeOnTheScreen();
    expect(screen.getByText('Ready on 27 December')).toBeOnTheScreen();
    expect(screen.getByText('Tell me when one is ready')).toBeOnTheScreen();
    expect(screen.getByText('One notification, never in quiet hours')).toBeOnTheScreen();
    expect(screen.queryByText('Month stories')).toBeNull();
    expect(screen.getByText('Stories are made on this phone from your own data, each time you open one. Switching stories off stops the stories and their notification. No data is deleted.')).toBeOnTheScreen();
    expect(screen.getByLabelText('Year story')).toHaveProp('value', true);
    expect(screen.getByLabelText('Tell me when one is ready')).toHaveProp('value', true);
    expect(screen.getByLabelText('Year story')).toBeEnabled();
  });

  it('switches the year story off through the saved preferences', async () => {
    const updateUserData = jest.fn(async () => true);
    await render(withAppData(<LookingBackScreen />, 'en', { updateUserData, userData: ON_NOTIFIED }));
    await fireEvent(screen.getByLabelText('Year story'), 'valueChange', false);
    expect(updateUserData).toHaveBeenCalledWith({ yearStory: false });
  });

  it('switches the notification off and on', async () => {
    const updateUserData = jest.fn(async () => true);
    await render(withAppData(<LookingBackScreen />, 'en', { updateUserData, userData: ON_NOTIFIED }));
    await fireEvent(screen.getByLabelText('Tell me when one is ready'), 'valueChange', false);
    expect(updateUserData).toHaveBeenCalledWith({ notifications: { ...ON_NOTIFIED.notifications, yearStoryReady: false } });
  });

  it('says notifications are off only when they are', async () => {
    await render(withAppData(<LookingBackScreen />, 'en', { userData: defaultUserData() }));
    expect(screen.getByText('Notifications are off. Switch them on under You, Notifications.')).toBeOnTheScreen();
    await screen.rerender(withAppData(<LookingBackScreen />, 'en', { userData: ON_NOTIFIED }));
    expect(screen.queryByText('Notifications are off. Switch them on under You, Notifications.')).toBeNull();
  });

  it('hides the year cards, keeps the switches and disables the notification switch while off', async () => {
    await render(withAppData(<LookingBackScreen />, 'en', { userData: OFF }));
    expect(screen.queryByTestId('looking-back-year')).toBeNull();
    expect(screen.queryByText('Watch')).toBeNull();
    expect(screen.queryByText('Earlier years')).toBeNull();
    expect(screen.getByText('Settings')).toBeOnTheScreen();
    expect(screen.getByLabelText('Year story')).toHaveProp('value', false);
    expect(screen.getByLabelText('Tell me when one is ready')).toHaveProp('disabled', true);
    expect(screen.getByText(/Switching stories off stops the stories/)).toBeOnTheScreen();
  });

  it('writes the settings in Dutch', async () => {
    await render(withAppData(<LookingBackScreen />, 'nl', { userData: OFF }));
    expect(screen.getByText('Instellingen')).toBeOnTheScreen();
    expect(screen.getByText('Jaarverhaal')).toBeOnTheScreen();
    expect(screen.getByText('Laat het me weten als er een klaar is')).toBeOnTheScreen();
  });

  it('keeps the row under You, says the stories are off and still opens the page', async () => {
    await render(withAppData(<ProfileScreen />, 'en', { userData: OFF }));
    expect(screen.getByTestId('profile-looking-back')).toHaveTextContent('Year stories are off', { exact: false });
    await fireEvent.press(screen.getByTestId('profile-looking-back'));
    expect(mockPush).toHaveBeenCalledWith('/you/looking-back');
  });

  it('shows no story when the story route is opened with the year story off', async () => {
    mockParams = { year: '2026' };
    await render(withAppData(<StoryScreen />, 'en', { userData: OFF }));
    expect(screen.getByText('Year stories are off')).toBeOnTheScreen();
    expect(screen.queryByTestId('story-progress')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Close'));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('shows no image screen when the year story is off', async () => {
    mockParams = { year: '2026' };
    await render(withAppData(<ImageScreen />, 'en', { userData: OFF }));
    expect(screen.getByText('Year stories are off')).toBeOnTheScreen();
    expect(screen.queryByTestId('image-fact-trainingTime')).toBeNull();
  });
});
