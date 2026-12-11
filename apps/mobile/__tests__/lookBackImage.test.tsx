import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ComponentProps, ComponentType, memo, ReactNode } from 'react';
import { PixelRatio, Platform, StyleSheet } from 'react-native';

import ImageScreen from '@/app/you/looking-back/image';
import { buildYearStory } from '@/data/lookBack/buildYearStory';
import type { MonthDials as MonthDialsComponent } from '@/ui/lookBack/MonthDials';
import { YearImage } from '@/ui/lookBack/YearImage';
import { IMAGE_PIXELS, IMAGE_VIEW, defaultFacts, lookBackImageName, toggleFact, type FactKind } from '@/data/lookBack/imageFacts';
import type { LookBackInput, ShareFact } from '@/data/lookBack/types';
import { saveSnapshotImage, shareSnapshotImage } from '@/data/shareImage';
import { defaultUserData } from '@/data/userData';
import type { Language } from '@/data/types';
import { StorySlide } from '@/ui/lookBack/StorySlide';

import { withAppData } from './support/appData';
import { fullStory } from './support/lookBackStories';
import { richInput } from './support/lookBackData';

const mockPush = jest.fn();
const mockDialRender = jest.fn();
let mockParams: { year?: string } = {};
let mockInput: LookBackInput | null = null;

jest.mock('expo-router', () => ({
  router: { push: (href: string) => mockPush(href), back: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/ui/lookBack/MonthDials', () => {
  const actual: { MonthDials: ComponentType<MonthDialsProps> } = jest.requireActual('@/ui/lookBack/MonthDials');
  return {
    ...actual,
    MonthDials: jest.requireActual<{ memo: typeof memo }>('react').memo((props: MonthDialsProps) => {
      mockDialRender();
      return <actual.MonthDials {...props} />;
    }),
  };
});
jest.mock('@/data/lookBack/useLookBack', () => ({ useLookBack: () => mockInput }));
jest.mock('@/data/shareImage', () => ({
  ...jest.requireActual<object>('@/data/shareImage'),
  shareSnapshotImage: jest.fn(),
  saveSnapshotImage: jest.fn(),
}));

type MonthDialsProps = ComponentProps<typeof MonthDialsComponent>;

const mockShare = jest.mocked(shareSnapshotImage);
const mockSave = jest.mocked(saveSnapshotImage);

const FACTS: readonly ShareFact[] = [
  { kind: 'trainingTime', seconds: 212 * 3_600 + 1_200 },
  { kind: 'strengthSets', sets: 1_860 },
  { kind: 'longestRun', days: 96, first: '2026-06-02', last: '2026-09-05' },
  { kind: 'sleepPerNight', seconds: 7 * 3_600 + 10 * 60 },
  { kind: 'hrvChange', deltaMs: 7 },
];

function atDate(iso: string): void {
  jest.useFakeTimers({
    now: new Date(`${iso}T12:00:00`),
    advanceTimers: true,
    doNotFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'nextTick', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'performance', 'hrtime'],
  });
}

async function flip(id: string): Promise<void> {
  await fireEvent(screen.getByTestId(id), 'valueChange', screen.getByTestId(id).props.value !== true);
}

describe('image facts', () => {
  it('switches on the first three facts and refuses a fourth', () => {
    expect(defaultFacts(FACTS)).toEqual(['trainingTime', 'strengthSets', 'longestRun']);
    expect(defaultFacts(FACTS.slice(0, 2))).toEqual(['trainingTime', 'strengthSets']);
    const three = defaultFacts(FACTS);
    expect(toggleFact(three, 'sleepPerNight', true)).toEqual(three);
    expect(toggleFact(three, 'strengthSets', false)).toEqual(['trainingTime', 'longestRun']);
    expect(toggleFact(['trainingTime', 'longestRun'], 'strengthSets', true)).toEqual(['trainingTime', 'strengthSets', 'longestRun']);
    expect(toggleFact(['trainingTime'], 'hrvChange', true)).toEqual(['trainingTime', 'hrvChange']);
    expect(toggleFact(['trainingTime'], 'trainingTime', true)).toEqual(['trainingTime']);
  });

  it('names the file and fixes the sizes', () => {
    expect(lookBackImageName(2026, 'story', 1_700_000_000_000)).toBe('openhoop-2026-story-1700000000000.png');
    expect(lookBackImageName(2026, 'square', 5)).toBe('openhoop-2026-square-5.png');
    expect(IMAGE_VIEW).toEqual({ story: { width: 252, height: 448 }, square: { width: 280, height: 280 } });
    expect(IMAGE_PIXELS).toEqual({ story: { width: 1080, height: 1920 }, square: { width: 1080, height: 1080 } });
  });
});

describe('image screen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = { year: '2026' };
    mockInput = richInput();
    mockShare.mockResolvedValue(undefined);
    mockSave.mockResolvedValue({ kind: 'saved', folderUri: 'content://downloads' });
    atDate('2027-01-02');
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  async function open(language: Language = 'en', name: string | null = null): Promise<void> {
    await render(withAppData(<ImageScreen />, language, { userData: { ...defaultUserData(), name } }));
  }

  const story = (): NonNullable<ReturnType<typeof buildYearStory>> => {
    const built = buildYearStory(richInput(), 2026, '2027-01-02');
    if (built === null) throw new Error('no story');
    return built;
  };

  function facts(): ShareFact['kind'][] {
    return story().facts.map((fact) => fact.kind);
  }

  function isOn(kind: ShareFact['kind']): boolean {
    return screen.getByTestId(`image-fact-${kind}`).props.value === true;
  }

  it('starts with the first three facts and the dials on, dates off, in the story format', async () => {
    await open();
    const kinds = facts();
    expect(kinds.length).toBeGreaterThanOrEqual(4);
    kinds.forEach((kind, index) => expect([kind, isOn(kind)]).toEqual([kind, index < 3]));
    expect(screen.getByTestId('image-dials').props.value).toBe(true);
    expect(screen.getByTestId('image-dates').props.value).toBe(false);
    expect(StyleSheet.flatten(screen.getByTestId('year-image-preview').props.style)).toMatchObject(IMAGE_VIEW.story);
    expect(screen.getByTestId('year-image-dials')).toBeTruthy();
    expect(screen.queryByTestId('year-image-dates')).toBeNull();
  });

  it('lays the captured view out at its true pixels and shows it scaled down in a clipped wrapper', async () => {
    jest.spyOn(PixelRatio, 'get').mockReturnValue(3);
    await open();
    expect(StyleSheet.flatten(screen.getByTestId('year-image').props.style)).toMatchObject({ width: 360, height: 640 });
    const wrapper = StyleSheet.flatten(screen.getByTestId('year-image-preview').props.style);
    expect(wrapper).toMatchObject({ width: 252, height: 448, overflow: 'hidden' });
    const scaler = StyleSheet.flatten(screen.getByTestId('year-image-scaler').props.style);
    expect(scaler.transform).toEqual([{ scale: 252 / 360 }]);
    expect(scaler).toMatchObject({ width: 360, height: 640, left: -(360 - 252) / 2, top: -(640 - 448) / 2 });
    expect(StyleSheet.flatten(screen.getByTestId('year-image').props.style).transform).toBeUndefined();
    await fireEvent.press(screen.getByText('Square'));
    expect(StyleSheet.flatten(screen.getByTestId('year-image').props.style)).toMatchObject({ width: 360, height: 360 });
    expect(StyleSheet.flatten(screen.getByTestId('year-image-preview').props.style)).toMatchObject({ width: 280, height: 280 });
  });

  it.each(['story', 'square'] as const)('draws two rows of six dials with counts of 18 and month names of 14 units on the %s image', async (format) => {
    jest.spyOn(PixelRatio, 'get').mockReturnValue(3);
    await open();
    if (format === 'square') await fireEvent.press(screen.getByText('Square'));
    const dials = screen.getByTestId('year-image-dials');
    expect(screen.getAllByTestId(/^year-image-dials-\d+-number$/)).toHaveLength(12);
    const rows = dials.children.filter((child) => typeof child !== 'string' && child.props.style !== undefined && StyleSheet.flatten(child.props.style).flexDirection === 'row');
    expect(rows).toHaveLength(2);
    expect(StyleSheet.flatten(screen.getByTestId('year-image-dials-1-number').props.style).fontSize).toBe(18);
    expect(StyleSheet.flatten(screen.getByTestId('year-image-dials-1-month').props.style).fontSize).toBe(14);
  });

  it('follows the pixel ratio of the phone', async () => {
    jest.spyOn(PixelRatio, 'get').mockReturnValue(2.625);
    await open();
    expect(StyleSheet.flatten(screen.getByTestId('year-image').props.style)).toMatchObject({ width: 1080 / 2.625, height: 1920 / 2.625 });
    expect(StyleSheet.flatten(screen.getByTestId('year-image-scaler').props.style).transform).toEqual([{ scale: 252 / (1080 / 2.625) }]);
  });

  it('refuses a fourth fact and keeps the order when one is switched off and another on', async () => {
    await open();
    const [a, , , d] = facts();
    if (a === undefined || d === undefined) throw new Error('too few facts');
    await flip(`image-fact-${d}`);
    expect(isOn(d)).toBe(false);
    expect(screen.getByTestId(`image-fact-${d}`).props.disabled).toBe(true);
    await flip(`image-fact-${a}`);
    expect(isOn(a)).toBe(false);
    await flip(`image-fact-${d}`);
    expect(isOn(d)).toBe(true);
    expect(screen.queryByTestId(`year-image-fact-${a}`)).toBeNull();
    expect(screen.getByTestId(`year-image-fact-${d}`)).toBeTruthy();
  });

  it('shares a 1080 x 1920 story image and saves a 1080 x 1080 square one', async () => {
    await open();
    await fireEvent.press(screen.getByTestId('image-share'));
    await waitFor(() => expect(mockShare).toHaveBeenCalledTimes(1));
    const shared = mockShare.mock.calls[0];
    expect(shared?.[1]).toMatch(/^openhoop-2026-story-\d+\.png$/);
    expect(shared?.[2]).toEqual({ width: 1080, height: 1920 });
    expect(mockSave).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText('Square'));
    expect(StyleSheet.flatten(screen.getByTestId('year-image-preview').props.style)).toMatchObject(IMAGE_VIEW.square);
    await fireEvent.press(screen.getByTestId('image-save'));
    expect(await screen.findByText('Image saved.')).toBeOnTheScreen();
    const saved = mockSave.mock.calls[0];
    expect(saved?.[1]).toMatch(/^openhoop-2026-square-\d+\.png$/);
    expect(saved?.[2]).toBe(Platform.OS === 'ios' ? 'ios' : 'android');
    expect(saved?.[3]).toEqual({ width: 1080, height: 1080 });
  });

  it('says so when sharing or saving fails, and stays quiet when the picker is cancelled', async () => {
    mockShare.mockRejectedValue(new Error('no'));
    await open();
    await fireEvent.press(screen.getByTestId('image-share'));
    expect(await screen.findByTestId('image-error')).toHaveTextContent(/could not be made or shared/);
    mockSave.mockResolvedValue({ kind: 'cancelled' });
    await fireEvent.press(screen.getByTestId('image-save'));
    await waitFor(() => expect(mockSave).toHaveBeenCalled());
    expect(screen.queryByTestId('image-error')).toBeNull();
    expect(screen.queryByText('Image saved.')).toBeNull();
  });

  it('says the save failed when saving fails', async () => {
    mockSave.mockRejectedValue(new Error('no folder'));
    await open();
    await fireEvent.press(screen.getByTestId('image-save'));
    expect(await screen.findByTestId('image-error')).toHaveTextContent('The image could not be saved there. Pick another folder and try again.');
  });

  it('locks every control while the image is being made, and starts nothing twice', async () => {
    let finish: () => void = () => undefined;
    mockShare.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    await open();
    await fireEvent.press(screen.getByTestId('image-share'));
    await fireEvent.press(screen.getByTestId('image-share'));
    await fireEvent.press(screen.getByTestId('image-save'));
    expect(mockShare).toHaveBeenCalledTimes(1);
    expect(mockSave).not.toHaveBeenCalled();
    for (const id of ['image-share', 'image-save']) expect(screen.getByTestId(id).props.accessibilityState).toMatchObject({ disabled: true });
    for (const id of ['image-dials', 'image-dates', ...facts().map((kind) => `image-fact-${kind}`)]) expect([id, screen.getByTestId(id).props.disabled]).toEqual([id, true]);
    await fireEvent.press(screen.getByText('Square'));
    expect(screen.getByTestId('year-image-preview')).toHaveStyle(IMAGE_VIEW.story);
    expect(mockShare.mock.calls[0]?.[2]).toEqual({ width: 1080, height: 1920 });
    await act(async () => finish());
    expect(screen.getByTestId('image-share').props.accessibilityState).toMatchObject({ disabled: false });
    await fireEvent.press(screen.getByText('Square'));
    expect(screen.getByTestId('year-image-preview')).toHaveStyle(IMAGE_VIEW.square);
  });

  it('clears "Image saved." when an option changes', async () => {
    await open();
    await fireEvent.press(screen.getByTestId('image-save'));
    expect(await screen.findByText('Image saved.')).toBeOnTheScreen();
    await flip('image-dates');
    expect(screen.queryByText('Image saved.')).toBeNull();
    await fireEvent.press(screen.getByTestId('image-save'));
    expect(await screen.findByText('Image saved.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByText('Square'));
    expect(screen.queryByText('Image saved.')).toBeNull();
  });

  it('says three is the most on a row that is disabled for it', async () => {
    await open();
    const [, , , d] = facts();
    expect(screen.getByTestId(`image-fact-${d}`).props.accessibilityHint).toBe('Three is the most on the image. Switch one off first.');
    expect(screen.getByTestId(`image-fact-${facts()[0]}`).props.accessibilityHint).toBeUndefined();
  });

  it('drops a fact that is no longer in the story so it does not count towards three', async () => {
    const view = await render(withAppData(<ImageScreen />, 'en'));
    expect(isOn('strengthSets')).toBe(true);
    mockInput = { ...richInput(), strength: [] };
    await view.rerender(withAppData(<ImageScreen />, 'en'));
    expect(screen.queryByTestId('image-fact-strengthSets')).toBeNull();
    expect(screen.queryByTestId('year-image-fact-strengthSets')).toBeNull();
    expect(screen.getByTestId('image-fact-sleepPerNight').props.disabled).toBe(false);
    await flip('image-fact-sleepPerNight');
    expect(isOn('sleepPerNight')).toBe(true);
  });

  it('draws only what is switched on, with exact wording', async () => {
    await open();
    const first = story().facts.slice(0, 3);
    expect(first.map((fact) => fact.kind)).toEqual(['trainingTime', 'strengthSets', 'longestRun']);
    expect(screen.getByTestId('year-image-kicker')).toHaveTextContent('My 2026, measured');
    expect(screen.getByTestId('year-image-days')).toHaveTextContent(/^\d+ days with the band on$/);
    expect(screen.getByTestId('year-image-fact-trainingTime-caption')).toHaveTextContent('hours of training');
    expect(screen.getByTestId('year-image-fact-strengthSets-caption')).toHaveTextContent('strength sets, every one logged');
    expect(screen.getByTestId('year-image-fact-longestRun-caption')).toHaveTextContent('days in a row with the band on');
    expect(screen.getByTestId('year-image-dials-legend')).toHaveTextContent('Days with the band on, each month');
    expect(screen.getByText('Free and open source.')).toBeOnTheScreen();
    expect(screen.getByText('Worked out on my phone.')).toBeOnTheScreen();
    expect(screen.getByText('OpenHoop')).toBeOnTheScreen();
    await flip('image-dates');
    expect(screen.getByTestId('year-image-dates')).toHaveTextContent('1 January – 31 December');
    await flip('image-dials');
    expect(screen.queryByTestId('year-image-dials')).toBeNull();
    expect(screen.queryByTestId('year-image-dials-legend')).toBeNull();
  });

  it('still makes a valid image with every fact, the dials and the dates off', async () => {
    await open();
    for (const kind of facts().slice(0, 3)) await flip(`image-fact-${kind}`);
    await flip('image-dials');
    for (const kind of facts()) expect(screen.queryByTestId(`year-image-fact-${kind}`)).toBeNull();
    expect(screen.getByTestId('year-image-kicker')).toBeOnTheScreen();
    expect(screen.getByTestId('year-image-days')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('image-share'));
    await waitFor(() => expect(mockShare).toHaveBeenCalledTimes(1));
  });

  it('puts no name on the image, in its text or in what screen readers hear', async () => {
    await open('en', 'Sam Example');
    await flip('image-dates');
    expect(screen.getByTestId('year-image')).not.toHaveTextContent(/Sam|Example/);
    expect(spoken()).not.toMatch(/Sam|Example/);
    expect(JSON.stringify(screen.toJSON())).not.toMatch(/Sam|Example/);
  });

  it('does not draw the dials again when only an unrelated render happens', async () => {
    const built = story();
    const props = { story: built, format: 'story' as const, facts: ['trainingTime' as const], dials: true, dates: false };
    const view = await render(withAppData(<YearImage {...props} />));
    const before = mockDialRender.mock.calls.length;
    await view.rerender(withAppData(<YearImage {...props} />));
    expect(mockDialRender.mock.calls.length).toBe(before);
  });

  const spoken = (): string => String(screen.getByTestId('image-preview').props.accessibilityLabel);

  it('describes what is on the image to screen readers, and follows the choices', async () => {
    await open();
    const first = spoken();
    expect(first).toMatch(/^Preview of the Story image for 2026\./);
    expect(first).toMatch(/\d+ days with the band on/);
    expect(first).toMatch(/[\d,]+ hours of training/);
    expect(first).toMatch(/[\d,]+ strength sets, every one logged/);
    expect(first).toMatch(/96 days in a row with the band on|\d+ days in a row with the band on/);
    expect(first).toContain('Days measured each month: Jan');
    expect(first).not.toContain('asleep a night');
    expect(first).not.toContain('1 January');

    await flip('image-dates');
    await flip('image-dials');
    await flip('image-fact-trainingTime');
    await flip('image-fact-sleepPerNight');
    await fireEvent.press(screen.getByText('Square'));
    const second = spoken();
    expect(second).toMatch(/^Preview of the Square image for 2026\./);
    expect(second).not.toContain('hours of training');
    expect(second).toContain('asleep a night');
    expect(second).not.toContain('Days measured each month');
    expect(second).toContain('1 January – 31 December');
  });

  it('describes the image in Dutch', async () => {
    await open('nl');
    expect(spoken()).toMatch(/^Voorvertoning van de afbeelding \(Story\) voor 2026\./);
    expect(spoken()).toContain('uur training');
    expect(spoken()).toContain('Dagen gemeten per maand');
  });

  it('writes the image in Dutch', async () => {
    await open('nl');
    expect(screen.getByText('Afbeelding opslaan')).toBeOnTheScreen();
    expect(screen.getByTestId('year-image-kicker')).toHaveTextContent('Mijn 2026, gemeten');
  });

  it.each([
    ['a year without a story', { year: '1900' }, 'There is no story for 1900 yet.'],
    ['no year, falling back to a year without a story', {}, 'There is no story for 2027 yet.'],
    ['a year that is not a number', { year: 'abc' }, 'There is no story for 2027 yet.'],
  ])('says so, with no controls, for %s', async (_name, params, line) => {
    mockParams = params;
    await open();
    expect(screen.getByTestId('image-none')).toHaveTextContent(line);
    expect(screen.queryByTestId('year-image')).toBeNull();
    expect(screen.queryByTestId('image-share')).toBeNull();
    expect(screen.queryByTestId('image-save')).toBeNull();
    expect(screen.queryByTestId('image-dials')).toBeNull();
    expect(screen.queryByTestId('image-format')).toBeNull();
  });

  it('says so in Dutch', async () => {
    mockParams = { year: '1900' };
    await open('nl');
    expect(screen.getByTestId('image-none')).toHaveTextContent('Er is nog geen verhaal voor 1900.');
  });
});

type Rendered = ReturnType<typeof screen.toJSON> | string;
type JsonNode = Exclude<NonNullable<ReturnType<typeof screen.toJSON>>, unknown[]>;

function textNodes(node: Rendered): JsonNode[] {
  if (typeof node === 'string' || node === null) return [];
  if (Array.isArray(node)) return node.flatMap((child) => textNodes(child));
  const below = (node.children ?? []).flatMap((child) => textNodes(child));
  return node.type === 'Text' ? [node, ...below] : below;
}

describe('every text on the image has a fixed size', () => {
  it.each(['story', 'square'] as const)('in the %s format with every fact, the dials and the dates on', async (format) => {
    const built = buildYearStory(richInput(), 2026, '2027-01-02');
    if (built === null) throw new Error('no story');
    const all: FactKind[] = ['trainingTime', 'strengthSets', 'longestRun', 'sleepPerNight', 'hrvChange'];
    await render(withAppData(<YearImage story={built} format={format} facts={all} dials dates />));
    const found = textNodes(screen.toJSON());
    expect(found.length).toBeGreaterThan(30);
    const scaling = found.filter((node) => {
      const props = node.props as { allowFontScaling?: boolean; maxFontSizeMultiplier?: number };
      return props.allowFontScaling !== false && (props.maxFontSizeMultiplier === undefined || props.maxFontSizeMultiplier > 1);
    });
    expect(scaling.map((node) => node.children)).toEqual([]);
  });

  it.each(['story', 'square'] as const)('keeps each fact number on one line in the %s format', async (format) => {
    const built = buildYearStory(richInput(), 2026, '2027-01-02');
    if (built === null) throw new Error('no story');
    await render(withAppData(<YearImage story={built} format={format} facts={['trainingTime', 'sleepPerNight', 'hrvChange']} dials dates />));
    for (const kind of ['trainingTime', 'sleepPerNight', 'hrvChange']) {
      const number = screen.getByTestId(`year-image-fact-${kind}-number`);
      expect(number.props.numberOfLines).toBe(1);
      expect(number.props.adjustsFontSizeToFit).toBe(true);
    }
  });
});

describe('Make an image on the close slide', () => {
  it('offers the button and calls back', async () => {
    const onImage = jest.fn();
    const base = fullStory();
    const close = base.slides.find((slide) => slide.kind === 'close');
    if (close === undefined) throw new Error('no close slide');
    await render(withAppData(<StorySlide slide={close} story={base} today="2027-01-02" index={11} count={12} onClose={jest.fn()} onRestart={jest.fn()} onImage={onImage} />));
    await fireEvent.press(screen.getByTestId('story-image'));
    expect(onImage).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Make an image')).toBeOnTheScreen();
    await act(async () => undefined);
  });
});
