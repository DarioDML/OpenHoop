import type { ShareFact } from './types';

export type FactKind = ShareFact['kind'];
export type ImageFormat = 'story' | 'square';

export const MAX_FACTS = 3;

export const FACT_ORDER: readonly FactKind[] = ['trainingTime', 'strengthSets', 'longestRun', 'sleepPerNight', 'hrvChange'];

export const IMAGE_VIEW: Record<ImageFormat, { width: number; height: number }> = {
  story: { width: 252, height: 448 },
  square: { width: 280, height: 280 },
};

export const IMAGE_PIXELS: Record<ImageFormat, { width: number; height: number }> = {
  story: { width: 1080, height: 1920 },
  square: { width: 1080, height: 1080 },
};

function inOrder(kinds: readonly FactKind[]): FactKind[] {
  return FACT_ORDER.filter((kind) => kinds.includes(kind));
}

export function defaultFacts(facts: readonly ShareFact[]): FactKind[] {
  return inOrder(facts.slice(0, MAX_FACTS).map((fact) => fact.kind));
}

export function keepAvailable(on: readonly FactKind[], facts: readonly ShareFact[]): FactKind[] {
  return inOrder(on.filter((kind) => facts.some((fact) => fact.kind === kind)));
}

export function toggleFact(on: readonly FactKind[], kind: FactKind, value: boolean): FactKind[] {
  if (!value) return inOrder(on.filter((item) => item !== kind));
  if (on.includes(kind) || on.length >= MAX_FACTS) return inOrder(on);
  return inOrder([...on, kind]);
}

export function lookBackImageName(year: number, format: ImageFormat, nowMs: number): string {
  return `openhoop-${year}-${format}-${nowMs}.png`;
}
