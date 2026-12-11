import { maxFontScale, typeScale, type TypeVariant } from '@/ui/theme';

export function textHeight(text: string, variant: TypeVariant, width: number, fontScale: number, letter: number): number {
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
