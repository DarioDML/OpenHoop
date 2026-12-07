export const GROUNDED_SHARE = 0.5;
const STEM_LENGTH = 4;
const MIN_WORD = 3;

function stems(text: string): Set<string> {
  const words = text.toLocaleLowerCase().match(/\p{L}+/gu) ?? [];
  return new Set(words.filter((word) => word.length >= MIN_WORD).map((word) => word.slice(0, STEM_LENGTH)));
}

export function groundedIn(saved: string, userMessage: string): boolean {
  const wanted = stems(saved);
  if (wanted.size === 0) return false;
  const said = stems(userMessage);
  let found = 0;
  for (const stem of wanted) if (said.has(stem)) found++;
  return found / wanted.size >= GROUNDED_SHARE;
}
