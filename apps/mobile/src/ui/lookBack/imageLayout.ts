import type { ImageFormat } from '@/data/lookBack/imageFacts';

export const LINE_RATIO = 1.3;
export const NUMBER_LINE_RATIO = 1.05;
export const RULE = 1;
export const DESIGN_WIDTH = 360;

export const DIAL_TEXT = { count: 18, month: 14, legend: 13 } as const;
export const DIAL_GAPS = { legend: 8, row: 8, label: 0 } as const;

export interface ImageMetrics {
  pad: number;
  top: number;
  bottom: number;
  kicker: number;
  line: number;
  number: number;
  caption: number;
  factGap: number;
  dial: number;
  perRow: number;
  rule: { before: number; after: number };
  footer: number;
  footnote: number;
}

export const IMAGE_METRICS: Record<ImageFormat, ImageMetrics> = {
  story: { pad: 28, top: 36, bottom: 28, kicker: 12, line: 14, number: 64, caption: 16, factGap: 10, dial: 47, perRow: 6, rule: { before: 10, after: 7 }, footer: 14, footnote: 11 },
  square: { pad: 16, top: 16, bottom: 16, kicker: 11, line: 12, number: 36, caption: 10, factGap: 10, dial: 40, perRow: 6, rule: { before: 8, after: 6 }, footer: 12, footnote: 9 },
};

export const IMAGE_UNITS: Record<ImageFormat, { width: number; height: number }> = {
  story: { width: DESIGN_WIDTH, height: 640 },
  square: { width: DESIGN_WIDTH, height: 360 },
};

export interface ImageContent {
  facts: number;
  captionLines: number;
  dates: boolean;
  dials: boolean;
}

export function dialsHeight(format: ImageFormat, dialCount: number): number {
  const m = IMAGE_METRICS[format];
  const rows = Math.ceil(dialCount / m.perRow);
  return DIAL_TEXT.legend * LINE_RATIO + DIAL_GAPS.legend + rows * (m.dial + DIAL_GAPS.label + DIAL_TEXT.month * LINE_RATIO) + (rows - 1) * DIAL_GAPS.row;
}

export function imageContentHeight(format: ImageFormat, content: ImageContent): number {
  const m = IMAGE_METRICS[format];
  const header = (m.kicker + m.line + (content.dates ? m.line : 0)) * LINE_RATIO;
  const fact = m.number * NUMBER_LINE_RATIO + m.caption * LINE_RATIO * content.captionLines;
  const facts = content.facts === 0 ? 0 : m.factGap + (format === 'story' ? content.facts * fact + (content.facts - 1) * m.factGap : fact);
  const dials = content.dials ? dialsHeight(format, 12) : 0;
  const footer = Math.max(m.footer * LINE_RATIO, 2 * m.footnote * LINE_RATIO);
  return m.top + header + facts + dials + m.rule.before + RULE + m.rule.after + footer + m.bottom;
}
