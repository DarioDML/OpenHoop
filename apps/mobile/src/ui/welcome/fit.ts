export const WELCOME_PAGES = 5;
export const LAST_PAGE = WELCOME_PAGES - 1;
export const TOP_BAR = 48;
export const SHEET_TOP_PAD = 28;
export const SHEET_GAP = 16;
export const STAGE_BAR = 8;

const DESIGN_HEIGHT = 844;
const DESIGN_SHEET = 298;
const DESIGN_LAST_SHEET = 380;
const SAME_SHEET = 40;
const MIN_SCROLL_TEXT = 48;

const MAX_HERO_TEXT = 1.3;
const MIN_HERO_TEXT = 0.85;

const HOOP_MIN = 72;
const HOOP_MARGIN = 24;
const START_HOOP = { max: 300, width: 264 / 390, margin: 72 / 398, center: 182 / 398 } as const;
const END_HOOP = { max: 250, width: 212 / 390, margin: 56 / 352, center: 158 / 352 } as const;

const RING_MIN = 72;
const RING_MAX = 250;
const RING_WIDTH = 0.6;
const RING_DESIGN = 200;
const CHART_DESIGN = 90;
const CHART_MAX = 120;
const GAPS = { aboveRing: 16, belowRing: 20, belowPills: 12, belowChart: 14, belowStages: 8, belowHours: 14 } as const;
const GAPS_TOTAL = Object.values(GAPS).reduce((sum, gap) => sum + gap, 0);
const GAPS_MIN = 0.5;
const GAPS_MAX = 1.25;
const FLEX_DESIGN = RING_DESIGN + CHART_DESIGN + GAPS_TOTAL;
const CHART_LABEL_TOP = 4;
const CHART_LABEL_LIFT = 10;
const MORNING_BUMP = 0.51;

// Android only finds an expo-font family when no bold weight is asked for; the family itself is already the right weight.
export const OWN_WEIGHT = { fontWeight: undefined } as const;

export const HERO_TEXT = {
  wordmark: { size: 34, line: 40 },
  date: { size: 14, line: 20 },
  pillLabel: { size: 13, line: 18 },
  pillValue: { size: 20, line: 21 },
  axis: { size: 12, line: 16 },
} as const;

export interface WelcomeFrame {
  width: number;
  height: number;
  top: number;
  bottom: number;
  fontScale: number;
}

export interface SheetNeed {
  text: number;
  actions: number;
}

export interface HoopHero {
  cx: number;
  cy: number;
  size: number;
}

export interface ScoreHero {
  ringTop: number;
  ring: number;
  pillsTop: number;
  pillHeight: number;
  chartLabelTop: number;
  lineTop: number;
  lineBottom: number;
  stagesTop: number;
  hoursTop: number;
}

export interface WelcomeFit {
  width: number;
  height: number;
  textScale: number;
  barTop: number;
  dateTop: number;
  wordmarkTop: number;
  sheetTops: readonly number[];
  scrolls: readonly boolean[];
  start: HoopHero;
  score: ScoreHero;
  end: HoopHero;
}

interface HeroText {
  wordmark: number;
  date: number;
  pill: number;
  axis: number;
  chartMin: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function heroTextScale(fontScale: number): number {
  return clamp(Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 1, MIN_HERO_TEXT, MAX_HERO_TEXT);
}

export function sheetBottomPad(inset: number, android: boolean): number {
  return Math.max(20, inset + (android ? 10 : 0));
}

function heroText(scale: number): HeroText {
  const axis = Math.ceil(HERO_TEXT.axis.line * scale);
  return {
    wordmark: Math.ceil(HERO_TEXT.wordmark.line * scale),
    date: Math.ceil(HERO_TEXT.date.line * scale),
    pill: Math.max(36, Math.ceil(HERO_TEXT.pillValue.line * scale) + 8),
    axis,
    chartMin: Math.ceil((axis + 2 * CHART_LABEL_TOP) / (1 - MORNING_BUMP)),
  };
}

function scoreFixed(frame: WelcomeFrame, text: HeroText): number {
  return frame.top + TOP_BAR + text.date + text.pill + STAGE_BAR + text.axis;
}

function scoreHero(frame: WelcomeFrame, text: HeroText, sheetTop: number): ScoreHero {
  const flex = Math.max(0, sheetTop - scoreFixed(frame, text));
  const k = flex / FLEX_DESIGN;
  const wantedChart = clamp(CHART_DESIGN * k, text.chartMin, CHART_MAX);
  const gap = clamp(k, GAPS_MIN, GAPS_MAX);
  const firstTop = frame.top + TOP_BAR + text.date + GAPS.aboveRing * gap;
  const room = flex - wantedChart - GAPS_TOTAL * gap;
  const ring = Math.floor(clamp(room, RING_MIN, Math.min(RING_MAX, frame.width * RING_WIDTH)));
  const spare = Math.max(0, room - ring);
  const chart = Math.min(CHART_MAX, wantedChart + spare / 2);
  const ringTop = firstTop + (spare - (chart - wantedChart)) / 2;
  const pillsTop = ringTop + ring + GAPS.belowRing * gap;
  const hoursTop = sheetTop - GAPS.belowHours * gap - text.axis;
  const stagesTop = hoursTop - GAPS.belowStages * gap - STAGE_BAR;
  const lineBottom = stagesTop - GAPS.belowChart * gap;
  const lineTop = lineBottom - chart;
  return { ringTop, ring, pillsTop, pillHeight: text.pill, chartLabelTop: lineTop + CHART_LABEL_TOP - Math.max(0, 1 - gap) * CHART_LABEL_LIFT, lineTop, lineBottom, stagesTop, hoursTop };
}

function hoopHero(width: number, top: number, sheetTop: number, spec: typeof START_HOOP | typeof END_HOOP): HoopHero {
  const space = sheetTop - top;
  const size = Math.round(clamp(Math.min(space - Math.max(HOOP_MARGIN, space * spec.margin), width * spec.width), HOOP_MIN, spec.max));
  return { cx: width / 2, cy: top + Math.max(size / 2 + 8, space * spec.center), size };
}

export function welcomeFit(frame: WelcomeFrame, needs: readonly SheetNeed[]): WelcomeFit {
  const { width, height } = frame;
  const textScale = heroTextScale(frame.fontScale);
  const text = heroText(textScale);
  const textOf = (page: number): number => needs[page]?.text ?? 0;
  const need = (page: number): number => SHEET_TOP_PAD + textOf(page) + SHEET_GAP + (needs[page]?.actions ?? 0) + frame.bottom;

  const wordmarkTop = frame.top + TOP_BAR + 16;
  const startTop = wordmarkTop + text.wordmark;
  const endTop = frame.top + TOP_BAR + text.date;
  const scoreMin = scoreFixed(frame, text) + GAPS_TOTAL * GAPS_MIN + text.chartMin + RING_MIN;
  const heroMin = [startTop + HOOP_MIN + HOOP_MARGIN, scoreMin, scoreMin, scoreMin, endTop + HOOP_MIN + HOOP_MARGIN];

  const shared = Math.max(need(1), need(2), need(3), (height * DESIGN_SHEET) / DESIGN_HEIGHT);
  const pair = need(0) - shared <= SAME_SHEET ? Math.max(shared, need(0)) : shared;
  const wanted = [Math.max(need(0), pair), pair, pair, pair, Math.max(need(LAST_PAGE), (height * DESIGN_LAST_SHEET) / DESIGN_HEIGHT)];
  const capped = wanted.map((value, page) => Math.ceil(Math.min(value, Math.max(height - (heroMin[page] ?? 0), need(page) - textOf(page) + MIN_SCROLL_TEXT))));
  const scoreSheet = Math.max(...capped.slice(1, LAST_PAGE));
  const sheets = capped.map((value, page) => (page > 0 && page < LAST_PAGE ? scoreSheet : value));
  const sheetTops = sheets.map((value) => height - value);
  const topOf = (page: number): number => sheetTops[page] ?? 0;

  return {
    width,
    height,
    textScale,
    barTop: frame.top,
    dateTop: frame.top + TOP_BAR,
    wordmarkTop,
    sheetTops,
    scrolls: sheets.map((value, page) => need(page) > value + 1),
    start: hoopHero(width, startTop, topOf(0), START_HOOP),
    score: scoreHero(frame, text, topOf(1)),
    end: hoopHero(width, endTop, topOf(LAST_PAGE), END_HOOP),
  };
}
