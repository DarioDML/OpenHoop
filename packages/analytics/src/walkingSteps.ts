import type { AccelSecond } from './autoSets';

/** Our own settings; docs/evidence.md says what they were checked against. */
export const WALKING_STEPS = {
  hz: 25,
  windowS: 4,
  maxGapS: 0.2,
  /** 67 to 188 steps a minute. */
  minStepS: 0.32,
  maxStepS: 0.9,
  minRhythm: 0.15,
  minSwingG: 0.03,
  /** A shorter period wins when its rhythm is nearly as strong: the longer one is then a whole stride. */
  strideShare: 0.4,
} as const;

const C = WALKING_STEPS;
const WINDOW = C.windowS * C.hz;

/** Steps a second in one window of acceleration size (g), or 0 when it holds no walking rhythm. */
export function stepRate(magnitude: ArrayLike<number>): number {
  const n = magnitude.length - 2;
  const change = new Float64Array(Math.max(n, 0));
  let mean = 0;
  for (let i = 0; i < n; i++) {
    const d = (magnitude[i + 2] ?? 0) - (magnitude[i] ?? 0);
    change[i] = d;
    mean += d / n;
  }
  let energy = 0;
  for (let i = 0; i < n; i++) {
    const d = (change[i] ?? 0) - mean;
    change[i] = d;
    energy += d * d;
  }
  if (n <= 0 || Math.sqrt(energy / n) < C.minSwingG) return 0;

  const first = Math.floor(C.minStepS * C.hz) - 1;
  const last = Math.ceil(C.maxStepS * C.hz) + 1;
  const rhythm = new Float64Array(last + 1);
  for (let lag = first; lag <= last && lag < n; lag++) {
    let both = 0;
    let a = 0;
    let b = 0;
    for (let i = 0; i + lag < n; i++) {
      const x = change[i] ?? 0;
      const y = change[i + lag] ?? 0;
      both += x * y;
      a += x * x;
      b += y * y;
    }
    rhythm[lag] = a > 0 && b > 0 ? both / Math.sqrt(a * b) : 0;
  }

  const peaks: { lag: number; height: number }[] = [];
  for (let lag = first + 1; lag < last; lag++) {
    const before = rhythm[lag - 1] ?? 0;
    const here = rhythm[lag] ?? 0;
    const after = rhythm[lag + 1] ?? 0;
    if (here < C.minRhythm || here < before || here <= after) continue;
    const bend = before - 2 * here + after;
    peaks.push({ lag: lag + (bend < 0 ? (before - after) / (2 * bend) : 0), height: here });
  }
  const best = Math.max(0, ...peaks.map((peak) => peak.height));
  const step = peaks.find((peak) => peak.height >= best * C.strideShare);
  return step === undefined ? 0 : C.hz / step.lag;
}

/** Counts steps from live wrist motion while walking. Use one for each stretch without a pause. */
export class WalkingStepCounter {
  private window: number[] = [];
  private lastSample = -Infinity;
  private slot = -Infinity;
  private slotSum = 0;
  private slotCount = 0;
  private fresh = true;
  private carry = 0;
  private pending = 0;

  /** New steps, or null when the second held no usable new motion. */
  add(second: AccelSecond & { rateHz: number }, unitsPerG: number): number | null {
    const { t, rateHz, accel: [x, y, z] } = second;
    if (!Number.isFinite(t) || !(rateHz >= C.hz) || !(unitsPerG > 0)) return null;
    const size = Math.min(x.length, y.length, z.length);
    let used = false;
    for (let i = 0; i < size; i++) {
      const at = t + i / rateHz;
      const g = Math.hypot(x[i] ?? NaN, y[i] ?? NaN, z[i] ?? NaN) / unitsPerG;
      if (at <= this.lastSample || !Number.isFinite(g) || g === 0) continue;
      if (at - this.lastSample > C.maxGapS) this.restart();
      this.lastSample = at;
      this.take(at, g);
      used = true;
    }
    return used ? this.count() : null;
  }

  private restart(): void {
    this.window = [];
    this.slot = -Infinity;
    this.slotSum = 0;
    this.slotCount = 0;
    this.fresh = true;
    this.pending = 0;
  }

  private take(at: number, g: number): void {
    const slot = Math.floor(at * C.hz + 1e-6);
    if (slot !== this.slot && this.slotCount > 0) {
      const value = this.slotSum / this.slotCount;
      for (let s = this.slot; s < slot; s++) {
        this.window.push(value);
        this.pending += 1;
      }
      this.slotSum = 0;
      this.slotCount = 0;
    }
    this.slot = slot;
    this.slotSum += g;
    this.slotCount += 1;
  }

  private count(): number {
    let steps = 0;
    while (this.window.length >= WINDOW && this.pending >= (this.fresh ? WINDOW : C.hz)) {
      const end = this.window.length - this.pending + (this.fresh ? WINDOW : C.hz);
      const covered = this.fresh ? WINDOW : C.hz;
      steps += stepRate(this.window.slice(end - WINDOW, end)) * (covered / C.hz);
      this.pending -= covered;
      this.fresh = false;
    }
    if (this.window.length > 2 * WINDOW) this.window = this.window.slice(-(WINDOW + this.pending));
    this.carry += steps;
    const whole = Math.floor(this.carry + 1e-9);
    this.carry -= whole;
    return whole;
  }
}
