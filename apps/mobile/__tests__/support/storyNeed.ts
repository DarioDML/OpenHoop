import type { Slide, Story } from '@/data/lookBack/types';
import type { Language } from '@/data/types';
import { translate, type TranslationKey, type TranslationParams } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { layoutFor } from '@/ui/layout';
import { ACTION_GAP, ACTION_ROW, FOOTNOTE_GAP, HEADLINE_GAP, visualMin, type StoryFrame, type StoryNeedParts } from '@/ui/lookBack/storyFit';
import { slideText } from '@/ui/lookBack/storyText';
import { maxFontScale, typeScale } from '@/ui/theme';

import { textHeight } from './textHeight';

const H1_LETTER = 0.55;
const TEXT_LETTER = 0.52;

export function contextOf(language: Language) {
  const t: TFunction = (key: TranslationKey, params?: TranslationParams) => translate(language, key, params);
  return { t, language, units: 'metric' as const, today: '2026-12-31' };
}

function leadLine(fontScale: number): number {
  return Math.ceil(typeScale.lead.lineHeight * Math.min(fontScale, maxFontScale.lead));
}

export interface SlideMeasure {
  need: StoryNeedParts;
  sub: number;
  headline: number;
  body: number;
  footnote: number;
}

export function measureOf(slide: Slide, story: Story, language: Language, frame: StoryFrame): SlideMeasure {
  const text = slideText(slide, story, contextOf(language));
  const gutter = layoutFor(frame.width, frame.height, frame.fontScale).gutter;
  const width = frame.width - 2 * gutter;
  const headline = textHeight(text.headline, 'h1', width, frame.fontScale, H1_LETTER);
  const body = text.body === '' ? 0 : textHeight(text.body, 'lead', width, frame.fontScale, TEXT_LETTER);
  const footnote = text.footnote === null ? 0 : textHeight(text.footnote, 'label', width, frame.fontScale, TEXT_LETTER);
  const lead = leadLine(frame.fontScale);
  const subLines = Math.max(1, Math.round(textHeight(text.sub, 'lead', width, frame.fontScale, TEXT_LETTER) / lead));
  return {
    need: {
      headline,
      body: body === 0 ? 0 : HEADLINE_GAP + body,
      footnote: footnote === 0 ? 0 : FOOTNOTE_GAP + footnote,
      actions: slide.kind === 'close' ? 2 * ACTION_ROW + ACTION_GAP : 0,
      subLines,
      minimum: visualMin(slide, frame.fontScale),
    },
    sub: subLines * lead,
    headline,
    body,
    footnote,
  };
}

export function needOf(slide: Slide, story: Story, language: Language, frame: StoryFrame): StoryNeedParts {
  return measureOf(slide, story, language, frame).need;
}
