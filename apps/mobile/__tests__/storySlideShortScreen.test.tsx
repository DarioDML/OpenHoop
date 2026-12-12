import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';

import type { Slide, Story } from '@/data/lookBack/types';
import type { Language } from '@/data/types';
import { NUMBER_FLOOR, NUMBER_SIZE, storyLayout, type StoryFrame } from '@/ui/lookBack/storyFit';
import { StorySlide } from '@/ui/lookBack/StorySlide';

import { withAppData } from './support/appData';
import { fullStory, shortStory } from './support/lookBackStories';
import { measureOf } from './support/storyNeed';

const FRAME: StoryFrame = { width: 375, height: 667, top: 20, bottom: 0, fontScale: 1.235 };
const mockWindow = { width: 375, height: 667, scale: 3, fontScale: 1.235 };

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: () => true },
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 20, bottom: 0, left: 0, right: 0 }) }));

function layoutOf(testID: string, height: number): Promise<unknown> {
  return fireEvent(screen.getByTestId(testID), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 343, height } } });
}

async function drawn(kind: Slide['kind'], story: Story, language: Language) {
  const slide = story.slides.find((s) => s.kind === kind);
  if (slide === undefined) throw new Error(`no ${kind}`);
  const measure = measureOf(slide, story, language, FRAME);
  await render(withAppData(<StorySlide slide={slide} story={story} today="2026-12-31" index={1} count={story.slides.length} onClose={jest.fn()} onRestart={jest.fn()} />, language));
  await fireEvent(screen.getByTestId(`story-slide-${kind}`), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: FRAME.width, height: FRAME.height } } });
  await layoutOf('story-sub', measure.sub);
  await layoutOf('story-headline', measure.headline);
  if (measure.body > 0) await layoutOf('story-body', measure.body);
  if (measure.footnote > 0) await layoutOf('story-footnote', measure.footnote);
  return { measure, layout: storyLayout(FRAME, measure.need) };
}

describe('story slide on a short screen', () => {
  it.each([
    ['weeks', shortStory(), 'nl'],
    ['close', fullStory(), 'en'],
    ['close', fullStory(), 'nl'],
  ] as const)('draws what the fit function says for the %s slide (%s)', async (kind, story, language) => {
    const { measure, layout } = await drawn(kind, story, language);
    expect(layout.numberSize).toBeLessThan(NUMBER_SIZE);
    expect(StyleSheet.flatten(screen.getByTestId('story-number').props.style).fontSize).toBe(layout.numberSize);
    expect(screen.queryByTestId('story-footnote') === null).toBe(!layout.showFootnote || measure.footnote === 0);
    expect(screen.queryByTestId('story-body') === null).toBe(!layout.showBody || measure.body === 0);
    expect(screen.getByTestId('story-headline')).toBeOnTheScreen();
    expect(screen.getByTestId('story-sub')).toBeOnTheScreen();
    expect(screen.getByTestId('story-kicker')).toBeOnTheScreen();
  });

  it('leaves the footnote of the Dutch weeks slide out of the tree and keeps the body', async () => {
    const { layout, measure } = await drawn('weeks', shortStory(), 'nl');
    expect(measure.footnote).toBeGreaterThan(0);
    expect(layout).toMatchObject({ numberSize: NUMBER_FLOOR, showFootnote: false, showBody: true });
    expect(screen.queryByTestId('story-footnote')).toBeNull();
    expect(screen.getByTestId('story-body')).toBeOnTheScreen();
  });

  it('keeps the footnote and the number size where the picture already has its room', async () => {
    const { layout } = await drawn('weeks', shortStory(), 'en');
    expect(layout).toMatchObject({ numberSize: NUMBER_SIZE, showFootnote: true, showBody: true });
    expect(screen.getByTestId('story-footnote')).toBeOnTheScreen();
    expect(StyleSheet.flatten(screen.getByTestId('story-number').props.style).fontSize).toBe(NUMBER_SIZE);
  });

  it('keeps both buttons on the close slide', async () => {
    await drawn('close', fullStory(), 'nl');
    expect(screen.getByTestId('story-again')).toBeOnTheScreen();
    expect(screen.getByTestId('story-done')).toBeOnTheScreen();
  });
});
