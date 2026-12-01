import type { TranslationKey, TranslationParams } from './index';
import type { TFunction } from './useT';

/** A text to show later. `terms` are names of other controls, translated too, so a text always names them as they are labelled. */
export interface Copy {
  key: TranslationKey;
  params?: TranslationParams;
  terms?: Readonly<Record<string, TranslationKey>>;
}

export function copyText({ key, params, terms }: Copy, t: TFunction): string {
  const named = Object.entries(terms ?? {}).map(([name, term]) => [name, t(term)] as const);
  return t(key, { ...params, ...Object.fromEntries(named) });
}

export function joinCopies(copies: readonly Copy[], t: TFunction): string {
  return copies.map((copy) => copyText(copy, t)).join(' ');
}
