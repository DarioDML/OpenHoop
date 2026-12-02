import { allTranslations } from '@/i18n';
import { darkColors, lightColors, typeScale, maxFontScale, type TypeVariant } from '@/ui/theme';
import { COMPACT_GUTTER, GUTTER, layoutFor } from '@/ui/layout';
import { pillScale } from '@/ui/welcome/ExamplePills';
import { ringLabel } from '@/ui/welcome/ExampleRing';
import { HERO_TEXT, LAST_PAGE, sheetBottomPad, welcomeFit, WELCOME_PAGES, type SheetNeed, type WelcomeFit, type WelcomeFrame } from '@/ui/welcome/fit';
import { hoopPath } from '@/ui/welcome/hoop';
import { heartRateLine, joinHeights, linePath } from '@/ui/welcome/line';
import { lineStops } from '@/ui/welcome/WelcomeBackdrop';

const DESIGN_FRAME: WelcomeFrame = { width: 390, height: 844, top: 44, bottom: 34, fontScale: 1 };
const DESIGN_NEEDS: readonly SheetNeed[] = [
  { text: 70 + 8 + 69, actions: 56 },
  { text: 35 + 8 + 69, actions: 56 },
  { text: 35 + 8 + 69, actions: 56 },
  { text: 35 + 8 + 69, actions: 56 },
  { text: 35 + 8 + 46, actions: 56 + 12 + 145 },
];

type Language = 'en' | 'nl';
const PAGE_KEYS = ['', 'night', 'morning', 'day', 'turn'] as const;

function copy(language: Language, key: string): string {
  return allTranslations[language][`onboarding.welcome.${key}`] ?? '';
}

function textHeight(text: string, variant: TypeVariant, width: number, fontScale: number, letter: number): number {
  const scale = Math.min(fontScale, maxFontScale[variant]);
  const size = typeScale[variant].fontSize * scale;
  const perLine = Math.max(1, Math.floor(width / (size * letter)));
  const lines = text.split('\n').reduce((sum, part) => {
    let used = 0;
    let count = 1;
    for (const word of part.split(' ')) {
      if (used > 0 && used + 1 + word.length > perLine) {
        count += 1;
        used = word.length;
      } else used += (used > 0 ? 1 : 0) + word.length;
    }
    return sum + count;
  }, 0);
  return Math.ceil(lines * typeScale[variant].lineHeight * scale);
}

function needsFor(language: Language, width: number, fontScale: number): SheetNeed[] {
  const gutter = layoutFor(width, 800, fontScale).compact ? COMPACT_GUTTER : GUTTER;
  const inner = width - 2 * gutter;
  const button = Math.max(56, Math.ceil(typeScale.action.lineHeight * Math.min(fontScale, maxFontScale.action)) + 16);
  return PAGE_KEYS.map((page, i) => {
    const title = copy(language, page === '' ? 'title' : `${page}Title`);
    const body = copy(language, page === '' ? 'body' : `${page}Body`);
    const text = textHeight(title, 'h1', inner, fontScale, 0.52) + 8 + textHeight(body, 'lead', inner, fontScale, 0.53);
    if (i < LAST_PAGE) return { text, actions: button };
    const rowText = inner - 32 - 40 - 12 - 12 - 18;
    const row = (name: string): number => Math.max(68, 24 + textHeight(copy(language, name), 'body', rowText, fontScale, 0.53) + 3 + textHeight(copy(language, `${name}Body`), 'label', rowText, fontScale, 0.53));
    return { text, actions: button + 12 + 8 + row('haveData') + 1 + row('demo') };
  });
}

const PHONES: ReadonlyArray<{ name: string; frame: Omit<WelcomeFrame, 'bottom'>; inset: number; android: boolean }> = [
  { name: '360x780 at 1.3, gesture bar', frame: { width: 360, height: 780, top: 32, fontScale: 1.3 }, inset: 24, android: true },
  { name: '360x780 at 1.3, button bar', frame: { width: 360, height: 780, top: 36, fontScale: 1.3 }, inset: 48, android: true },
  { name: '360x780 at 1.0', frame: { width: 360, height: 780, top: 32, fontScale: 1 }, inset: 48, android: true },
  { name: '375x667 at 1.0', frame: { width: 375, height: 667, top: 20, fontScale: 1 }, inset: 0, android: false },
  { name: '390x844 at 1.0', frame: { width: 390, height: 844, top: 47, fontScale: 1 }, inset: 34, android: false },
  { name: '430x932 at 1.0', frame: { width: 430, height: 932, top: 59, fontScale: 1 }, inset: 34, android: false },
];

const CASES = PHONES.flatMap(({ name, frame, inset, android }) => (['en', 'nl'] as const).map((language) => ({ name, language, frame: { ...frame, bottom: sheetBottomPad(inset, android) } })));

function expectInOrder(values: readonly number[]): void {
  values.slice(1).forEach((value, i) => expect(value).toBeGreaterThanOrEqual((values[i] ?? 0) - 0.01));
}

describe('welcome layout at the size of the design', () => {
  const fit = welcomeFit(DESIGN_FRAME, DESIGN_NEEDS);

  it('puts every part where the artboards have it', () => {
    expect(fit.sheetTops).toEqual([546, 546, 546, 546, 464]);
    expect(fit.start).toEqual({ cx: 195, cy: 330, size: 264 });
    expect(fit.end).toEqual({ cx: 195, cy: 270, size: 212 });
    expect(fit.score).toEqual({ ringTop: 128, ring: 200, pillsTop: 348, pillHeight: 36, chartLabelTop: 400, lineTop: 396, lineBottom: 486, stagesTop: 500, hoursTop: 516 });
  });

  it('draws the line of the artboards', () => {
    const joins = joinHeights(fit);
    [460.6, 442.6, 455.9, 459.9].forEach((y, i) => expect(Math.abs((joins[i] ?? 0) - y)).toBeLessThan(i === 2 ? 8 : 0.06));
    const lines = heartRateLine(fit);
    expect(linePath(lines, 0, 390).startsWith('M0 334.9C0.8 335.3 3.3 335.9 5 337.2')).toBe(true);
    expect(linePath(lines, 4, 390).endsWith('195 270')).toBe(true);
  });

  it('draws the hoop of the app icon', () => {
    expect(hoopPath(264, [0])).toBe('M6.91 -131.82A132 132 0 0 1 77.06 -107.17L51.76 -71.98A88.66 88.66 0 0 0 4.64 -88.54Z');
    expect(hoopPath(212, [0])).toBe('M5.55 -105.85A106 106 0 0 1 61.89 -86.06L41.56 -57.8A71.19 71.19 0 0 0 3.73 -71.1Z');
  });
});

describe.each(CASES)('welcome layout on $name ($language)', ({ frame, language }) => {
  const needs = needsFor(language, frame.width, frame.fontScale);
  const fit: WelcomeFit = welcomeFit(frame, needs);

  it('never scrolls and never cuts the sheet text', () => {
    expect(fit.scrolls).toEqual([false, false, false, false, false]);
    needs.forEach((need, i) => {
      const sheet = frame.height - (fit.sheetTops[i] ?? 0);
      expect(sheet).toBeGreaterThanOrEqual(28 + need.text + 16 + need.actions + frame.bottom);
    });
  });

  it('keeps the art inside what is left above the sheet', () => {
    const { score } = fit;
    const date = fit.dateTop + HERO_TEXT.date.line * fit.textScale;
    const axis = HERO_TEXT.axis.line * fit.textScale;
    expectInOrder([date, score.ringTop, score.ringTop + score.ring, score.pillsTop, score.pillsTop + score.pillHeight, score.lineTop + 1, score.lineBottom, score.stagesTop, score.stagesTop + 8, score.hoursTop, score.hoursTop + axis, fit.sheetTops[1] ?? 0]);
    expect(score.ring).toBeGreaterThanOrEqual(84);
    expectInOrder([fit.wordmarkTop + HERO_TEXT.wordmark.line * fit.textScale, fit.start.cy - fit.start.size / 2, fit.start.cy + fit.start.size / 2, fit.sheetTops[0] ?? 0]);
    expectInOrder([date, fit.end.cy - fit.end.size / 2, fit.end.cy + fit.end.size / 2, fit.sheetTops[LAST_PAGE] ?? 0]);
    expect(fit.start.size).toBeGreaterThanOrEqual(100);
    expect(fit.end.size).toBeGreaterThanOrEqual(80);
    expect(fit.start.size).toBeLessThan(frame.width);
  });

  it('keeps the heart-rate line in one piece and above the sheets', () => {
    const lines = heartRateLine(fit);
    expect(lines).toHaveLength(WELCOME_PAGES);
    lines.forEach((line, i) => {
      const next = lines[i + 1];
      expect(line.every(({ y }) => y < (fit.sheetTops[i] ?? 0) && y > fit.barTop)).toBe(true);
      expect(line[0]?.x).toBe(0);
      if (next === undefined) return;
      expect(line.at(-1)?.x).toBeCloseTo(frame.width, 6);
      expect(next[0]?.y).toBeCloseTo(line.at(-1)?.y ?? Number.NaN, 6);
    });
  });

  it('keeps the line clear of the pills', () => {
    const { pillsTop, pillHeight } = fit.score;
    for (const page of [1, 2, 3]) {
      const behind = (heartRateLine(fit)[page] ?? []).filter(({ x, y }) => y < pillsTop + pillHeight && x > 16 && x < frame.width - 16);
      expect(behind).toEqual([]);
    }
  });

  it('fits the pills and the ring label', () => {
    const gutter = layoutFor(frame.width, frame.height, frame.fontScale).gutter;
    const pills = [
      { label: copy(language, 'target'), value: '45–62' },
      { label: copy(language, 'run'), value: '44 min' },
    ];
    expect(pillScale(pills, frame.width - 2 * gutter, fit.textScale)).toBeGreaterThanOrEqual(1);
    const load = language === 'en' ? ['Load', 'of 100'] : ['Belasting', 'van 100'];
    const { lines, size } = ringLabel(load, ' · ', fit.score.ring, fit.textScale);
    expect(size).toBeGreaterThanOrEqual(8);
    expect(lines.join(' · ')).toBe(load.join(' · '));
  });
});

describe('welcome layout rules', () => {
  it('shrinks the art, not the text, when the text grows', () => {
    const small = welcomeFit(DESIGN_FRAME, DESIGN_NEEDS);
    const large = welcomeFit(DESIGN_FRAME, DESIGN_NEEDS.map((need) => ({ ...need, text: need.text + 140 })));
    expect(large.score.ring).toBeLessThan(small.score.ring);
    expect(large.start.size).toBeLessThan(small.start.size);
    expect(large.end.size).toBeLessThan(small.end.size);
    expect(large.scrolls).toEqual([false, false, false, false, false]);
  });

  it('keeps the buttons on screen and scrolls the text when nothing else is left', () => {
    const needs = DESIGN_NEEDS.map((need) => ({ ...need, text: 700 }));
    const fit = welcomeFit({ ...DESIGN_FRAME, width: 360, height: 780, fontScale: 2 }, needs);
    expect(fit.scrolls).toEqual([true, true, true, true, true]);
    needs.forEach((need, i) => expect(780 - (fit.sheetTops[i] ?? 0)).toBeGreaterThanOrEqual(28 + 48 + 16 + need.actions + DESIGN_FRAME.bottom));
    expect(fit.score.ring).toBe(72);
  });

  it.each([
    ['dark', darkColors],
    ['light', lightColors],
  ])('carries the line colour from screen to screen in the %s theme', (_, colors) => {
    for (let page = 0; page < LAST_PAGE; page += 1) {
      expect(lineStops(colors, page).at(-1)?.color).toBe(lineStops(colors, page + 1)[0]?.color);
    }
  });
});
