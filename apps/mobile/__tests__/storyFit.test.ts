import type { Slide, Story } from '@/data/lookBack/types';
import type { Language } from '@/data/types';
import { translate, type TranslationKey, type TranslationParams } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { layoutFor } from '@/ui/layout';
import { ACTION_GAP, ACTION_ROW, FOOTNOTE_GAP, HEADLINE_GAP, KICKER, NUMBER, SHEET_PAD, SUB_LINES, TOP_BAR, VISUAL_MIN, storyFit, visualMin, type StoryFrame } from '@/ui/lookBack/storyFit';
import { slideText } from '@/ui/lookBack/storyText';
import { maxFontScale, typeScale } from '@/ui/theme';

import { FULL_SLIDES, SHORT_SLIDES, fullStory, shortStory } from './support/lookBackStories';
import { textHeight } from './support/textHeight';

const FRAME: StoryFrame = { width: 360, height: 780, top: 24, bottom: 48, fontScale: 1.3 };

const H1_LETTER = 0.55;
const TEXT_LETTER = 0.52;

function contextOf(language: Language) {
  const t: TFunction = (key: TranslationKey, params?: TranslationParams) => translate(language, key, params);
  return { t, language, units: 'metric' as const, today: '2026-12-31' };
}

function lineCount(text: string, width: number, fontScale: number): number {
  const scaled = Math.ceil(typeScale.lead.lineHeight * Math.min(fontScale, maxFontScale.lead));
  return text === '' ? 0 : Math.round(textHeight(text, 'lead', width, fontScale, TEXT_LETTER) / scaled);
}

function fitOf(slide: Slide, story: Story, language: Language, frame: StoryFrame): { visual: number; kind: Slide['kind'] } {
  const text = slideText(slide, story, contextOf(language));
  const gutter = layoutFor(frame.width, frame.height, frame.fontScale).gutter;
  const width = frame.width - 2 * gutter;
  const headline = textHeight(text.headline, 'h1', width, frame.fontScale, H1_LETTER);
  const body = text.body === '' ? 0 : HEADLINE_GAP + textHeight(text.body, 'lead', width, frame.fontScale, TEXT_LETTER);
  const footnote = text.footnote === null ? 0 : FOOTNOTE_GAP + textHeight(text.footnote, 'label', width, frame.fontScale, TEXT_LETTER);
  const actions = slide.kind === 'close' ? 2 * ACTION_ROW + ACTION_GAP : 0;
  const subLines = Math.max(1, lineCount(text.sub, width, frame.fontScale));
  return { visual: storyFit(frame, { text: headline + body + footnote, actions, subLines }).visual, kind: slide.kind };
}

const EXTRA_FULL: readonly Slide[] = [
  { kind: 'opening', measured: 341, periodDays: 365, source: 'both' },
  { kind: 'opening', measured: 341, periodDays: 365, source: 'imported' },
  { kind: 'bedtime', medianMin: 1_395, points: [], shift: { first: 3, last: 11, minutes: 40 } },
  { kind: 'bedtime', medianMin: 1_395, points: [], shift: null },
  { kind: 'training', totalS: 3_600 * 1_212, sessions: 300, kinds: [], imported: true, source: 'imported' },
  { kind: 'load', weekStart: '2026-09-28', weekMean: 17, yearMean: 9.66, weeks: [] },
  {
    kind: 'otherWay',
    items: [
      { value: 'restingHr', first: { month: 1, value: 55, count: 28, source: 'band' }, last: { month: 12, value: 58, count: 28, source: 'band' } },
      { value: 'sleep', first: { month: 1, value: 25_800, count: 28, source: 'band' }, last: { month: 12, value: 24_000, count: 28, source: 'band' } },
      { value: 'steps', first: { month: 1, value: 8_000, count: 28, source: 'band' }, last: { month: 12, value: 6_800, count: 28, source: 'band' } },
      { value: 'training', first: { month: 1, value: 3_600, count: 28, source: 'band' }, last: { month: 12, value: 1_800, count: 28, source: 'band' } },
    ],
    months: [],
  },
  { kind: 'run', days: 96, first: '2026-06-02', last: '2026-09-05', source: 'both' },
  { kind: 'run', days: 96, first: '2026-06-02', last: '2026-09-05', source: 'imported' },
  { kind: 'records', beats: 12, rows: [], earlierYear: 2025 },
  { kind: 'compare', earlier: 2025, earlierSource: 'both', rows: [{ value: 'restingHr', earlier: 57, current: 55 }], left: ['trainingWeek', 'sleep', 'strengthSets', 'steps'] },
  { kind: 'compare', earlier: 2025, earlierSource: 'band', rows: [{ value: 'sleep', earlier: 25_200, current: 26_100 }], left: ['strengthSets', 'steps'] },
];

const EXTRA_SHORT: readonly Slide[] = [
  { kind: 'shortOpening', spanDays: 26, since: '2026-12-06', until: '2026-12-25', measured: 18, slides: 5 },
  { kind: 'sessions', count: 11, kinds: [], imported: true, strengthSets: 96, strengthSessions: 3 },
  { kind: 'sessions', count: 1, kinds: [], imported: false, strengthSets: 0, strengthSessions: 0 },
  { kind: 'nights', meanS: 25_320, nights: [{ day: '2026-12-06', asleepS: 25_000 }], longest: { day: '2026-12-19', asleepS: 31_200 }, shortest: { day: '2026-12-10', asleepS: 18_900 }, missing: ['2026-12-07', '2026-12-08', '2026-12-09'] },
  { kind: 'close', measured: 25, slides: 5, short: true },
];

const CASES = (['en', 'nl'] as const).flatMap((language) => [
  ...[...FULL_SLIDES, ...EXTRA_FULL].map((slide) => ({ language, story: fullStory(), slide })),
  ...[...SHORT_SLIDES, ...EXTRA_SHORT].map((slide) => ({ language, story: shortStory(), slide })),
]);

describe('story slide layout', () => {
  it('uses the sizes of the design', () => {
    expect([TOP_BAR, KICKER, NUMBER, SUB_LINES, VISUAL_MIN, SHEET_PAD]).toEqual([56, 20, 118, 2, 96, 24]);
  });

  it('gives the visual what is left under the header and above the sheet', () => {
    const base = storyFit(FRAME, { text: 200, actions: 0 }).visual;
    expect(storyFit(FRAME, { text: 250, actions: 0 }).visual).toBe(base - 50);
    expect(storyFit(FRAME, { text: 200, actions: 56 }).visual).toBeLessThan(base - 56);
    expect(storyFit(FRAME, { text: 200, actions: 0, subLines: 1 }).visual).toBeGreaterThan(base);
    expect(storyFit({ ...FRAME, height: 900 }, { text: 200, actions: 0 }).visual).toBe(base + 120);
  });

  it('keeps room for the gesture bar at the bottom of the sheet', () => {
    expect(storyFit({ ...FRAME, bottom: 0 }, { text: 200, actions: 0 }).visual).toBe(storyFit({ ...FRAME, bottom: SHEET_PAD }, { text: 200, actions: 0 }).visual);
    expect(storyFit({ ...FRAME, bottom: 48 }, { text: 200, actions: 0 }).visual).toBe(storyFit({ ...FRAME, bottom: 24 }, { text: 200, actions: 0 }).visual - 24);
  });

  it('asks for at least the minimum visual for every kind of slide', () => {
    for (const slide of [...FULL_SLIDES, ...SHORT_SLIDES]) expect(visualMin(slide, 1.3)).toBeGreaterThanOrEqual(VISUAL_MIN);
    const opening = FULL_SLIDES[0];
    const sleep = FULL_SLIDES[1];
    if (opening === undefined || sleep === undefined) throw new Error('no slides');
    expect(visualMin(opening, 1.3)).toBeGreaterThan(visualMin(sleep, 1.3));
    expect(visualMin(opening, 1.3)).toBeGreaterThan(visualMin(opening, 1));
  });

  it.each(CASES.map((c) => [c.language, c.slide.kind, c.story.short ? 'short' : 'full', c] as const))('fits the sheet and the picture at 360 dp wide and font scale 1.3 (%s, %s, %s)', (_language, _kind, _story, c) => {
    const fit = fitOf(c.slide, c.story, c.language, FRAME);
    expect(fit.visual).toBeGreaterThanOrEqual(visualMin(c.slide, FRAME.fontScale));
  });

  it.each([
    { width: 360, height: 780, top: 24, bottom: 48, fontScale: 1 },
    { width: 412, height: 915, top: 32, bottom: 34, fontScale: 1 },
  ])('fits at %j', (frame) => {
    for (const c of CASES) expect(fitOf(c.slide, c.story, c.language, frame).visual).toBeGreaterThanOrEqual(visualMin(c.slide, frame.fontScale));
  });
});
