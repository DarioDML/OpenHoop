import type { Night, Outcome } from '@openhoop/analytics';
import type { Derived } from '../store/types';

export function unmeasuredAsMissing<T>(outcome: Outcome<T>, night: Night): Outcome<T> {
  return !outcome.ok && night.periods.length === 0 ? { ok: false, reason: 'missing-signal', algo: outcome.algo } : outcome;
}

export function mapOutcome<T, U>(outcome: Outcome<T>, f: (value: T) => U): Outcome<U> {
  return outcome.ok ? { ...outcome, value: f(outcome.value) } : outcome;
}

export function derive(outcome: Outcome<number>, algo: string = outcome.algo): Derived {
  return outcome.ok
    ? { value: outcome.value, reason: null, coverage: outcome.coverage, algo }
    : { value: null, reason: outcome.reason, coverage: null, algo };
}

export function missing(reason: string, algo: string): Derived {
  return { value: null, reason, coverage: null, algo };
}

export function lastValues(values: readonly (number | null)[], count: number): number[] {
  const out: number[] = [];
  for (let i = values.length - 1; i >= 0 && out.length < count; i--) {
    const v = values[i];
    if (v !== null && v !== undefined) out.push(v);
  }
  return out.reverse();
}

export function mean(values: readonly number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}
