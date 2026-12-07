import { ACTIVITY_MAX_S } from './activity';

const HOUR_S = 3_600;

export const PLAUSIBLE_SPAN_MAX_S = ACTIVITY_MAX_S;
export const PLAUSIBLE_SLEEP_MAX_S = 20 * HOUR_S;
export const PLAUSIBLE_HR_MIN_BPM = 25;
export const PLAUSIBLE_HR_MAX_BPM = 230;

export const SET_ASIDE_SLEEP_REASON = 'implausible-sleep';
export const SET_ASIDE_HEART_RATE_REASON = 'implausible-heart-rate';
export type SetAsideValueReason = typeof SET_ASIDE_SLEEP_REASON | typeof SET_ASIDE_HEART_RATE_REASON;

export type SpanProblem = 'end-not-after-start' | 'too-long';
export type HeartRateProblem = 'heart-rate-out-of-range';
export type PlausibilityProblem = SpanProblem | HeartRateProblem;

function checkSpan(start: number, end: number, maxS: number, allowEmpty: boolean): SpanProblem | null {
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 'end-not-after-start';
  if (allowEmpty ? end < start : end <= start) return 'end-not-after-start';
  return end - start > maxS ? 'too-long' : null;
}

export function spanProblem(start: number, end: number): SpanProblem | null {
  return checkSpan(start, end, PLAUSIBLE_SPAN_MAX_S, false);
}

export function sleepProblem(onset: number, offset: number): SpanProblem | null {
  return checkSpan(onset, offset, PLAUSIBLE_SLEEP_MAX_S, true);
}

export function heartRateProblem(bpm: number | null): HeartRateProblem | null {
  if (bpm === null) return null;
  return Number.isFinite(bpm) && bpm >= PLAUSIBLE_HR_MIN_BPM && bpm <= PLAUSIBLE_HR_MAX_BPM ? null : 'heart-rate-out-of-range';
}
