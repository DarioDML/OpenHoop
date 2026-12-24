export const CLOCK_MAX_DRIFT_S = 5;

export const MAX_CLOCK_OFFSET_S = 120;

/** 2024-01-01 UTC. This band model is newer, so an earlier time only says that a clock was never set or had restarted. */
export const UNDATED_BEFORE_S = 1_704_067_200;

/** The latest time a reading can truly have, given when it was read; null when the phone clock itself was not set. */
export function latestBelievableS(nowS: number): number | null {
  return nowS < UNDATED_BEFORE_S ? null : nowS + MAX_CLOCK_OFFSET_S;
}

export function isBelievable(t: number, nowS: number): boolean {
  const latest = latestBelievableS(nowS);
  return latest === null || t <= latest;
}
