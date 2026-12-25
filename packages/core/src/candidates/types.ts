import type { Outcome } from '@openhoop/analytics';
import { isOneOf } from '@openhoop/protocol/guards';

export const CANDIDATE_METRICS = ['hrv', 'restingHr', 'respiratory', 'skinTemp', 'readiness', 'sleepScore', 'maxHr', 'load', 'stages'] as const;
export type CandidateMetric = (typeof CANDIDATE_METRICS)[number];

export function isCandidateMetric(value: string): value is CandidateMetric {
  return isOneOf(CANDIDATE_METRICS, value);
}

export type FirstDiffers = { kind: 'any-night' } | { kind: 'after-nights'; nights: number } | { kind: 'observed-max' };

export interface AlgoVersion<I, O, B = unknown> {
  algo: string;
  firstDiffers?: FirstDiffers;
  run(input: I): O;
  /** The same calculation with everything behind it. `run` returns its outcome. */
  explain?(input: I): B & { outcome: O };
}

export interface AlgoProbe<I, O> {
  algo: string;
  probe: string;
  run(input: I): O;
}

export type Features = Readonly<Record<string, number>>;
export type FitParams = Readonly<Record<string, number>>;

export interface FitRow {
  features: Features;
  reference: number;
}

export interface FittedVersion<I> {
  algo: string;
  features(input: I): Features | null;
  fit(rows: readonly FitRow[]): FitParams | null;
  predict(features: Features, params: FitParams): number | null;
}

export interface ShadowNumber {
  value: number | null;
  reason: string | null;
  features: Features | null;
}

export interface AlgoSlot<I, O, B = unknown> {
  metric: CandidateMetric;
  current: AlgoVersion<I, O, B>;
  candidates: readonly AlgoVersion<I, O, B>[];
  probes: readonly AlgoProbe<I, O>[];
  fitted: readonly FittedVersion<I>[];
  valueOf(output: O): ShadowNumber;
}

export function explained<I, O, B extends { outcome: O }>(algo: string, explain: (input: I) => B): AlgoVersion<I, O, B> {
  return { algo, run: (input) => explain(input).outcome, explain };
}

export function outcomeNumber(outcome: Outcome<number>): ShadowNumber {
  return outcome.ok ? { value: outcome.value, reason: null, features: null } : { value: null, reason: outcome.reason, features: null };
}
