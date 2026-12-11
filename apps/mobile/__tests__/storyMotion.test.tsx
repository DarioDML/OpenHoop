import { act, render, renderHook, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { AccessibilityInfo, Animated, StyleSheet } from 'react-native';

import { MonthDials, RUN_DIAL_PALETTE } from '@/ui/lookBack/MonthDials';
import { StoryBars, StoryLine, chartPalette } from '@/ui/lookBack/StoryCharts';
import { DIAL_RINGS_MS, REDUCED_FADE_MS, STORY_TOTAL_MS, StoryDrawContext, span, useStoryMotion } from '@/ui/lookBack/useStoryMotion';
import { darkColors } from '@/ui/theme';

import { withAppData } from './support/appData';
import { buildYearStory } from '@/data/lookBack/buildYearStory';

import { FULL_GAPS, bandDays, inputOf } from './support/lookBackData';
import { fullStory } from './support/lookBackStories';

function track(node: Animated.Value | Animated.AnimatedInterpolation<number>): { current: number } {
  const seen = { current: NaN };
  node.addListener(({ value }) => {
    seen.current = value;
  });
  return seen;
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

describe('story motion', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('draws from nothing to everything over the whole story time', async () => {
    const { result } = await renderHook(() => useStoryMotion(0, false));
    const draw = track(result.current.draw);
    await advance(STORY_TOTAL_MS / 2);
    expect(draw.current).toBeGreaterThan(0.3);
    expect(draw.current).toBeLessThan(0.7);
    await advance(STORY_TOTAL_MS);
    expect(draw.current).toBe(1);
  });

  it('stops while held and goes on from the same place when released', async () => {
    const { result, rerender } = await renderHook((props: { paused: boolean }) => useStoryMotion(0, props.paused), { initialProps: { paused: false } });
    const draw = track(result.current.draw);
    await advance(400);
    await rerender({ paused: true });
    const held = draw.current;
    expect(held).toBeGreaterThan(0);
    await advance(2_000);
    expect(draw.current).toBe(held);
    await rerender({ paused: false });
    await advance(STORY_TOTAL_MS);
    expect(draw.current).toBe(1);
  });

  it('starts again from nothing on the next slide', async () => {
    const { result, rerender } = await renderHook((props: { index: number }) => useStoryMotion(props.index, false), { initialProps: { index: 0 } });
    const draw = track(result.current.draw);
    await advance(STORY_TOTAL_MS + 100);
    expect(draw.current).toBe(1);
    await rerender({ index: 1 });
    expect(draw.current).toBeLessThan(0.1);
  });

  it('turns a span of the draw into a value between its ends', async () => {
    const draw = new Animated.Value(0);
    await render(<Animated.View testID="rise" style={{ opacity: span(draw, 400, 400, 1, 0) }} />);
    await act(async () => draw.setValue(300 / STORY_TOTAL_MS));
    expect(screen.getByTestId('rise')).toHaveStyle({ opacity: 1 });
    await act(async () => draw.setValue(600 / STORY_TOTAL_MS));
    expect(StyleSheet.flatten(screen.getByTestId('rise').props.style).opacity).toBeCloseTo(0.5, 5);
    await act(async () => draw.setValue(1));
    expect(screen.getByTestId('rise')).toHaveStyle({ opacity: 0 });
  });

  it('only fades when reduce motion is on', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);

    function Probe() {
      const motion = useStoryMotion(0, false);
      return (
        <>
          <Animated.View testID="number" style={motion.number} />
          <Animated.View testID="text" style={motion.text} />
          <Animated.View testID="draw" style={{ opacity: motion.draw }} />
        </>
      );
    }

    await render(<Probe />);
    await advance(10);
    const opacity = (id: string): unknown => StyleSheet.flatten(screen.getByTestId(id).props.style).opacity;
    const transform = (id: string): unknown => StyleSheet.flatten(screen.getByTestId(id).props.style).transform;
    expect(Number(opacity('number'))).toBeLessThan(0.5);
    expect(Number(opacity('text'))).toBeLessThan(0.5);
    expect(opacity('draw')).toBe(1);
    await advance(REDUCED_FADE_MS / 2);
    expect(Number(opacity('number'))).toBeGreaterThan(0.2);
    expect(Number(opacity('number'))).toBeLessThan(1);
    await advance(REDUCED_FADE_MS);
    expect(opacity('number')).toBe(1);
    expect(opacity('text')).toBe(1);
    expect(opacity('draw')).toBe(1);
    for (const id of ['number', 'text']) expect(transform(id)).toBeUndefined();
  });

  describe('before the reduce motion setting is known', () => {
    function Probe() {
      const motion = useStoryMotion(0, false);
      return <Animated.View testID="probe" style={motion.number} />;
    }

    function recordTimings(): unknown[] {
      const targets: unknown[] = [];
      const real = Animated.timing;
      jest.spyOn(Animated, 'timing').mockImplementation((value, config) => {
        targets.push(value);
        return real(value, config);
      });
      return targets;
    }

    it('starts no animation until the setting is known, then moves the slide when it is off', async () => {
      let answer: (value: boolean) => void = () => undefined;
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockReturnValue(
        new Promise<boolean>((resolve) => {
          answer = resolve;
        }),
      );
      const targets = recordTimings();
      const { result } = await renderHook(() => useStoryMotion(0, false));
      await advance(50);
      expect(targets).toHaveLength(0);
      await act(async () => answer(false));
      expect(targets).toHaveLength(1);
      expect(targets[0]).toBe(result.current.draw);
    });

    it('never starts a move or draw animation when the setting is on', async () => {
      let answer: (value: boolean) => void = () => undefined;
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockReturnValue(
        new Promise<boolean>((resolve) => {
          answer = resolve;
        }),
      );
      const targets = recordTimings();
      await render(<Probe />);
      await advance(50);
      expect(targets).toHaveLength(0);
      await act(async () => answer(true));
      await advance(REDUCED_FADE_MS + 50);
      expect(targets).toHaveLength(1);
      expect(StyleSheet.flatten(screen.getByTestId('probe').props.style).transform).toBeUndefined();
      expect(StyleSheet.flatten(screen.getByTestId('probe').props.style).opacity).toBe(1);
    });
  });

  describe('pictures', () => {
    const palette = chartPalette(darkColors.metric.sleep);

    async function renderAt(draw: Animated.Value, child: ReactElement): Promise<void> {
      await render(withAppData(<StoryDrawContext.Provider value={draw}>{child}</StoryDrawContext.Provider>));
    }

    async function setDraw(draw: Animated.Value, ms: number): Promise<void> {
      await act(async () => draw.setValue(ms / STORY_TOTAL_MS));
    }

    it('grows each bar from the baseline, one after another', async () => {
      const draw = new Animated.Value(0);
      await renderAt(draw, <StoryBars values={[10, 20, 30]} labels={['a', 'b', 'c']} highlight={null} highlightLabel="" palette={palette} label="Bars" />);
      expect(screen.getByTestId('story-bar-0')).toHaveStyle({ transform: [{ scaleY: 0 }], transformOrigin: 'bottom' });
      await setDraw(draw, 200);
      expect(screen.getByTestId('story-bar-0')).toHaveStyle({ transform: [{ scaleY: 0.5 }] });
      expect(screen.getByTestId('story-bar-2')).toHaveStyle({ transform: [{ scaleY: 150 / 400 }] });
      await setDraw(draw, 600);
      expect(screen.getByTestId('story-bar-2')).toHaveStyle({ transform: [{ scaleY: 1 }] });
    });

    it('draws a line along its path with the dash offset', async () => {
      const draw = new Animated.Value(0);
      await renderAt(draw, <StoryLine values={[1, 3, 2, 5]} endLabels={null} peak={null} palette={palette} label="Line" width={300} height={100} />);
      const length = Number(screen.getByTestId('story-line-path').props.strokeDasharray[0]);
      expect(Number(screen.getByTestId('story-line-path').props.strokeDashoffset)).toBeCloseTo(length);
      await setDraw(draw, 300);
      expect(Number(screen.getByTestId('story-line-path').props.strokeDashoffset)).toBeCloseTo(length / 2);
      await setDraw(draw, 600);
      expect(Number(screen.getByTestId('story-line-path').props.strokeDashoffset)).toBeCloseTo(0);
    });

    it('draws the month rings one month after another, then fades in the counts', async () => {
      const draw = new Animated.Value(0);
      const story = fullStory();
      await renderAt(draw, <MonthDials dials={story.dials} palette={RUN_DIAL_PALETTE} variant="plain" size={48} testID="dial" />);
      const length = (id: string): number => Number(screen.getAllByTestId(id)[0]?.props.strokeDasharray[0]);
      const offset = (id: string): number => Number(screen.getAllByTestId(id)[0]?.props.strokeDashoffset);
      expect(offset('dial-1-day')).toBeCloseTo(length('dial-1-day'));
      await setDraw(draw, 200);
      expect(offset('dial-12-day')).toBeCloseTo(length('dial-12-day'));
      expect(offset('dial-1-day')).toBeLessThan(length('dial-1-day'));
      await setDraw(draw, DIAL_RINGS_MS);
      expect(offset('dial-12-day')).toBeCloseTo(0);
      expect(offset('dial-1-day')).toBeCloseTo(0);
    });

    it('draws the dimmed rings first and the run arcs over them on the run slide', async () => {
      const draw = new Animated.Value(0);
      const story = fullStory();
      await renderAt(draw, <MonthDials dials={story.dials} palette={RUN_DIAL_PALETTE} variant="run" size={48} testID="dial" />);
      const offset = (id: string): number => Number(screen.getAllByTestId(id)[0]?.props.strokeDashoffset);
      const length = (id: string): number => Number(screen.getAllByTestId(id)[0]?.props.strokeDasharray[0]);
      await setDraw(draw, DIAL_RINGS_MS);
      expect(offset('dial-7-day')).toBeCloseTo(0);
      expect(offset('dial-7-run')).toBeCloseTo(length('dial-7-run'));
      await setDraw(draw, DIAL_RINGS_MS + 500);
      expect(offset('dial-7-run')).toBeCloseTo(0);
    });

    it('animates fewer than 80 paths on the opening slide of a full year with 24 missing days', async () => {
      const input = inputOf({ days: bandDays('2026-01-01', '2026-12-31', { gaps: FULL_GAPS }) });
      const story = buildYearStory(input, 2026, '2027-01-02');
      if (story === null) throw new Error('no story');
      await renderAt(new Animated.Value(0), <MonthDials dials={story.dials} palette={RUN_DIAL_PALETTE} variant="plain" size={48} testID="dial" />);
      const animated = screen.getAllByTestId(/^dial-\d+-(day|run)$/).filter((node) => node.props.strokeDasharray !== undefined);
      expect(animated.length).toBeLessThan(80);
      expect(animated.length).toBeGreaterThan(12);
    });

    it('animates fewer than 120 paths on the run slide', async () => {
      const input = inputOf({ days: bandDays('2026-01-01', '2026-12-31', { gaps: FULL_GAPS }) });
      const story = buildYearStory(input, 2026, '2027-01-02');
      if (story === null) throw new Error('no story');
      await renderAt(new Animated.Value(0), <MonthDials dials={story.dials} palette={RUN_DIAL_PALETTE} variant="run" size={48} testID="dial" />);
      const animated = screen.getAllByTestId(/^dial-\d+-(day|run)$/).filter((node) => node.props.strokeDasharray !== undefined);
      expect(animated.length).toBeLessThan(120);
    });

    it('ends the clock when the last arc and the count fade have finished', () => {
      expect(STORY_TOTAL_MS).toBe(DIAL_RINGS_MS + 500 + 150);
    });
  });
});
