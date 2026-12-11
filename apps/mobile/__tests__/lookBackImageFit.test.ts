import { allTranslations } from '@/i18n';
import type { Language } from '@/data/types';
import type { ImageFormat } from '@/data/lookBack/imageFacts';
import { DIAL_TEXT, IMAGE_METRICS, IMAGE_UNITS, imageContentHeight } from '@/ui/lookBack/imageLayout';

const LANGUAGES: readonly Language[] = ['en', 'nl'];
const FORMATS: readonly ImageFormat[] = ['story', 'square'];
const SLACK = 8;
const CHAR_WIDTH = 0.55;

const CAPTIONS = [
  'lookBack.image.caption.trainingTime',
  'lookBack.image.caption.strengthSets',
  'lookBack.image.caption.longestRunBand',
  'lookBack.image.caption.longestRunMeasured',
  'lookBack.image.caption.sleepPerNight',
  'lookBack.image.caption.hrvChange',
] as const;

function lines(text: string, size: number, width: number): number {
  const perLine = Math.floor(width / (size * CHAR_WIDTH));
  let count = 1;
  let used = 0;
  for (const word of text.split(' ')) {
    if (used > 0 && used + 1 + word.length > perLine) {
      count += 1;
      used = word.length;
    } else used += (used > 0 ? 1 : 0) + word.length;
  }
  return count;
}

function captionWidth(format: ImageFormat): number {
  const m = IMAGE_METRICS[format];
  const inner = IMAGE_UNITS[format].width - 2 * m.pad;
  return format === 'story' ? inner : (inner - 2 * m.factGap) / 3;
}

function widestCaption(format: ImageFormat, language: Language): number {
  const m = IMAGE_METRICS[format];
  return Math.max(...CAPTIONS.map((key) => lines(allTranslations[language][key] ?? '', m.caption, captionWidth(format))));
}

describe('the year image fits its format', () => {
  it.each(FORMATS.flatMap((format) => LANGUAGES.map((language) => [format, language] as const)))('%s in %s has room to spare with three facts, dials and dates on', (format, language) => {
    const captionLines = Math.max(widestCaption(format, language), format === 'square' ? 2 : 1);
    const used = imageContentHeight(format, { facts: 3, captionLines, dates: true, dials: true });
    expect(captionLines).toBeLessThanOrEqual(format === 'square' ? 2 : 1);
    expect(IMAGE_UNITS[format].height - used).toBeGreaterThanOrEqual(SLACK);
  });

  it('draws the dial counts and month names at the same size on both formats, 54 and 42 px on the 1080 px image', () => {
    expect(DIAL_TEXT.count * (1080 / IMAGE_UNITS.story.width)).toBe(54);
    expect(DIAL_TEXT.month * (1080 / IMAGE_UNITS.square.width)).toBe(42);
    expect(IMAGE_METRICS.square.perRow).toBe(IMAGE_METRICS.story.perRow);
  });
});
