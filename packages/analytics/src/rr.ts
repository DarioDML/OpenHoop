export const RR_MIN_MS = 300;
export const RR_MAX_MS = 2000;
export const RR_MAX_STEP_MS = 200;

export function inRrRange(x: number): boolean {
  return x >= RR_MIN_MS && x <= RR_MAX_MS;
}

export function cleanRr(rrMs: readonly number[], maxStepMs: number = RR_MAX_STEP_MS): number[] {
  const out: number[] = [];
  let prev: number | null = null;
  for (const x of rrMs) {
    if (!inRrRange(x)) continue;
    if (prev === null || Math.abs(x - prev) < maxStepMs) out.push(x);
    prev = x;
  }
  return out;
}

export function rmssd(rrMs: number[], maxStepMs: number = RR_MAX_STEP_MS): number | null {
  let count = 0;
  let sum = 0;
  let prev: number | null = null;
  for (const x of rrMs) {
    if (!inRrRange(x)) continue;
    if (prev !== null) {
      const d = x - prev;
      if (Math.abs(d) < maxStepMs) {
        sum += d * d;
        count++;
      }
    }
    prev = x;
  }
  return count < 10 ? null : Math.sqrt(sum / count);
}

export const RR_ARTEFACT_BPM = 16;
export const RR_MEDIAN_SPAN = 7;
export const RR_NORMAL_NEIGHBOURS = 2;
const RR_MEDIAN_MIN_VALUES = 4;

export interface RrCleaning {
  accepted: boolean[];
  kept: number;
  total: number;
}

function sortedMedian(values: Float64Array, count: number): number {
  for (let i = 1; i < count; i++) {
    const v = values[i] as number;
    let j = i - 1;
    while (j >= 0 && (values[j] as number) > v) {
      values[j + 1] = values[j] as number;
      j--;
    }
    values[j + 1] = v;
  }
  const mid = count >> 1;
  const hi = values[mid] as number;
  return (count & 1) === 1 ? hi : ((values[mid - 1] as number) + hi) / 2;
}

export function cleanRrRelative(rrMs: readonly number[]): RrCleaning {
  const n = rrMs.length;
  const half = (RR_MEDIAN_SPAN - 1) >> 1;
  const near = new Float64Array(RR_MEDIAN_SPAN);
  const normal = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const x = rrMs[i] as number;
    if (!(x >= RR_MIN_MS && x <= RR_MAX_MS)) continue;
    let count = 0;
    const lo = i > half ? i - half : 0;
    const hi = i + half < n ? i + half : n - 1;
    for (let j = lo; j <= hi; j++) {
      const v = rrMs[j] as number;
      if (v >= RR_MIN_MS && v <= RR_MAX_MS) near[count++] = v;
    }
    if (count < RR_MEDIAN_MIN_VALUES) continue;
    if (Math.abs(60_000 / x - 60_000 / sortedMedian(near, count)) <= RR_ARTEFACT_BPM) normal[i] = 1;
  }
  const accepted: boolean[] = new Array<boolean>(n).fill(false);
  let kept = 0;
  const limit = n - RR_NORMAL_NEIGHBOURS;
  for (let i = RR_NORMAL_NEIGHBOURS; i < limit; i++) {
    if (
      normal[i - 2] === 1 &&
      normal[i - 1] === 1 &&
      normal[i] === 1 &&
      normal[i + 1] === 1 &&
      normal[i + 2] === 1
    ) {
      accepted[i] = true;
      kept++;
    }
  }
  return { accepted, kept, total: n };
}

/** `afterGap` holds the beats that follow missing seconds; they are not compared with the beat before the gap. */
export function rmssdAccepted(
  rrMs: readonly number[],
  accepted: readonly boolean[],
  from = 0,
  to: number = rrMs.length,
  afterGap?: Pick<ReadonlySet<number>, 'has'>,
): number | null {
  let count = 0;
  let sum = 0;
  const end = to - 1;
  for (let i = from; i < end; i++) {
    if (accepted[i] !== true || accepted[i + 1] !== true || afterGap?.has(i + 1) === true) continue;
    const d = (rrMs[i + 1] as number) - (rrMs[i] as number);
    sum += d * d;
    count++;
  }
  return count < 10 ? null : Math.sqrt(sum / count);
}

export function stepRejectedShare(rrMs: readonly number[]): number | null {
  if (rrMs.length === 0) return null;
  return 1 - cleanRr(rrMs).length / rrMs.length;
}
