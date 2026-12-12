import type { Slide } from '@/data/lookBack/types';
import { maxFontScale, typeScale, type TypeVariant } from '@/ui/theme';

export const TOP_BAR = 56;
export const KICKER = 20;
export const NUMBER = 118;
export const NUMBER_SIZE = 112;
export const NUMBER_FLOOR = 72;
const NUMBER_LINE = 1.05;
export const SUB_LINES = 2;
export const VISUAL_MIN = 96;
export const SHEET_PAD = 24;

export const STACK_GAP = 12;
export const HEADLINE_GAP = 8;
export const FOOTNOTE_GAP = 16;
export const ACTION_ROW = 56;
export const ACTION_GAP = 12;
export const ACTION_TOP = 16;
export const DIAL_SIZE = 42;
export const DIAL_MIN = 26;
export const DIAL_ROW_GAP = 8;
export const DIAL_LEGEND_GAP = 8;
export const DIAL_LABEL_GAP = 0;
export const KIND_BAR = 28;
export const KIND_GAP = 12;
export const KIND_ROW_PAD = 8;
export const RECORD_ROW_PAD = 8;
export const TABLE_ROW_PAD = 12;
export const TABLE_HEAD_GAP = 8;
export const ROWS = 3;

export interface StoryFrame {
  width: number;
  height: number;
  top: number;
  bottom: number;
  fontScale: number;
}

export interface StoryNeed {
  text: number;
  actions: number;
  subLines?: number;
}

export interface StoryNeedParts {
  headline: number;
  body: number;
  footnote: number;
  actions: number;
  subLines?: number;
  minimum: number;
}

export interface StoryLayout {
  numberSize: number;
  showBody: boolean;
  showFootnote: boolean;
  visual: number;
}

export function numberHeight(size: number): number {
  return Math.round(size * NUMBER_LINE);
}

function line(variant: TypeVariant, fontScale: number): number {
  return Math.ceil(typeScale[variant].lineHeight * Math.min(fontScale, maxFontScale[variant]));
}

export function storyFit(frame: StoryFrame, need: StoryNeed): { visual: number } {
  const kicker = Math.max(KICKER, line('ringLabel', frame.fontScale));
  const sub = line('lead', frame.fontScale) * (need.subLines ?? SUB_LINES);
  const header = frame.top + TOP_BAR + kicker + NUMBER + sub + STACK_GAP;
  const actions = need.actions > 0 ? ACTION_TOP + need.actions : 0;
  const sheet = SHEET_PAD + need.text + actions + Math.max(SHEET_PAD, frame.bottom);
  return { visual: frame.height - header - sheet };
}

export function storyLayout(frame: StoryFrame, need: StoryNeedParts): StoryLayout {
  const visualOf = (size: number, body: boolean, footnote: boolean): number => {
    const text = need.headline + (body ? need.body : 0) + (footnote ? need.footnote : 0);
    return storyFit(frame, { text, actions: need.actions, subLines: need.subLines }).visual + NUMBER - numberHeight(size);
  };
  let numberSize = NUMBER_SIZE;
  while (numberSize > NUMBER_FLOOR && visualOf(numberSize, true, true) < need.minimum) numberSize -= 1;
  let showFootnote = true;
  let showBody = true;
  if (visualOf(numberSize, true, true) < need.minimum && need.footnote > 0) showFootnote = false;
  if (visualOf(numberSize, true, showFootnote) < need.minimum && need.body > 0) showBody = false;
  return { numberSize, showBody, showFootnote, visual: visualOf(numberSize, showBody, showFootnote) };
}

export function dialsHeight(fontScale: number, size: number = DIAL_SIZE): number {
  const label = line('label', fontScale);
  return label + DIAL_LEGEND_GAP + 2 * (size + DIAL_LABEL_GAP + label) + DIAL_ROW_GAP;
}

export function dialSize(available: number, fontScale: number): number {
  const spare = available - dialsHeight(fontScale, 0);
  return Math.max(DIAL_MIN, Math.min(DIAL_SIZE, Math.floor(spare / 2)));
}

export function visualMin(slide: Slide, fontScale: number): number {
  const body = line('body', fontScale);
  const label = line('label', fontScale);
  switch (slide.kind) {
    case 'opening':
    case 'shortOpening':
    case 'close':
    case 'run':
      return Math.max(VISUAL_MIN, dialsHeight(fontScale, DIAL_MIN));
    case 'records':
      return Math.max(VISUAL_MIN, slide.rows.length * (body + label + RECORD_ROW_PAD));
    case 'compare':
      return Math.max(VISUAL_MIN, label + TABLE_HEAD_GAP + slide.rows.length * (body + TABLE_ROW_PAD));
    case 'weeks':
      return Math.max(VISUAL_MIN, label + TABLE_HEAD_GAP + ROWS * (body + TABLE_ROW_PAD));
    case 'training':
    case 'sessions':
      return Math.max(VISUAL_MIN, KIND_BAR + KIND_GAP + Math.ceil(slide.kinds.length / 2) * (body + KIND_ROW_PAD));
    default:
      return VISUAL_MIN;
  }
}
