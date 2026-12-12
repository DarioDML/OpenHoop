import type { Slide, Story } from '@/data/lookBack/types';
import type { Language } from '@/data/types';
import { KICKER, NUMBER, NUMBER_FLOOR, NUMBER_SIZE, SHEET_PAD, SUB_LINES, TOP_BAR, VISUAL_MIN, storyFit, storyLayout, visualMin, type StoryFrame, type StoryNeedParts } from '@/ui/lookBack/storyFit';

import { FULL_SLIDES, SHORT_SLIDES, fullStory, shortStory } from './support/lookBackStories';
import { needOf } from './support/storyNeed';

const FRAME: StoryFrame = { width: 360, height: 780, top: 24, bottom: 48, fontScale: 1.3 };

function fitOf(slide: Slide, story: Story, language: Language, frame: StoryFrame): { visual: number; kind: Slide['kind'] } {
  const need = needOf(slide, story, language, frame);
  return { visual: storyFit(frame, { text: need.headline + need.body + need.footnote, actions: need.actions, subLines: need.subLines }).visual, kind: slide.kind };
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

  const SHORT_FRAMES: readonly StoryFrame[] = [
    { width: 375, height: 667, top: 20, bottom: 0, fontScale: 1.235 },
    { width: 360, height: 640, top: 24, bottom: 0, fontScale: 1 },
    { width: 360, height: 640, top: 24, bottom: 0, fontScale: 1.3 },
    { width: 320, height: 568, top: 20, bottom: 0, fontScale: 1 },
  ];

  it.each(SHORT_FRAMES.map((frame) => [`${frame.width}x${frame.height} at ${frame.fontScale}`, frame] as const))('keeps the picture at its minimum and everything inside the frame on a short screen (%s)', (_name, frame) => {
    for (const c of CASES) {
      const need = needOf(c.slide, c.story, c.language, frame);
      const layout = storyLayout(frame, need);
      const drawn = need.headline + (layout.showBody ? need.body : 0) + (layout.showFootnote ? need.footnote : 0);
      expect(layout.visual).toBeGreaterThanOrEqual(need.minimum);
      expect(layout.numberSize).toBeGreaterThanOrEqual(NUMBER_FLOOR);
      expect(layout.numberSize).toBeLessThanOrEqual(NUMBER_SIZE);
      const used = storyFit({ ...frame, height: 0 }, { text: drawn, actions: need.actions, subLines: need.subLines }).visual;
      expect(frame.height - used - (NUMBER - Math.round(layout.numberSize * 1.05)) - layout.visual).toBeGreaterThanOrEqual(0);
    }
  });

  it('changes nothing at 360 dp wide and font scale 1.3', () => {
    for (const c of CASES) {
      const layout = storyLayout(FRAME, needOf(c.slide, c.story, c.language, FRAME));
      expect(layout.numberSize).toBe(NUMBER_SIZE);
      expect(layout.showBody).toBe(true);
      expect(layout.showFootnote).toBe(true);
    }
  });

  it('gives way in order: number, then footnote, then body', () => {
    const need: StoryNeedParts = { headline: 90, body: 80, footnote: 40, actions: 0, subLines: 2, minimum: 200 };
    const roomy = storyFit(FRAME, { text: 210, actions: 0 }).visual;
    const frameFor = (spare: number): StoryFrame => ({ ...FRAME, height: FRAME.height - (roomy - need.minimum) + spare });
    const fits = storyLayout(frameFor(0), need);
    expect(fits).toMatchObject({ numberSize: NUMBER_SIZE, showBody: true, showFootnote: true });
    const smaller = storyLayout(frameFor(-20), need);
    expect(smaller.numberSize).toBeLessThan(NUMBER_SIZE);
    expect(smaller.numberSize).toBeGreaterThan(NUMBER_FLOOR);
    expect(smaller).toMatchObject({ showBody: true, showFootnote: true });
    expect(smaller.visual).toBeGreaterThanOrEqual(need.minimum);
    const noFootnote = storyLayout(frameFor(-(NUMBER - Math.round(NUMBER_FLOOR * 1.05)) - 10), need);
    expect(noFootnote).toMatchObject({ numberSize: NUMBER_FLOOR, showBody: true, showFootnote: false });
    expect(noFootnote.visual).toBeGreaterThanOrEqual(need.minimum);
    const noBody = storyLayout(frameFor(-(NUMBER - Math.round(NUMBER_FLOOR * 1.05)) - need.footnote - 10), need);
    expect(noBody).toMatchObject({ numberSize: NUMBER_FLOOR, showBody: false, showFootnote: false });
    expect(noBody.visual).toBeGreaterThanOrEqual(need.minimum);
  });

  it('keeps the floor and reports a short picture when even that is not enough', () => {
    const need: StoryNeedParts = { headline: 90, body: 80, footnote: 40, actions: 0, subLines: 2, minimum: 400 };
    const layout = storyLayout(FRAME, need);
    expect(layout).toMatchObject({ numberSize: NUMBER_FLOOR, showBody: false, showFootnote: false });
    expect(layout.visual).toBeLessThan(need.minimum);
  });
});
