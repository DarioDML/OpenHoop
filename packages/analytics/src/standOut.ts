/**
 * Which of a day's values stood out from the wearer's own days. OpenHoop's own rule (parity C): it gives a direction
 * and a distance, never a cause and never good or bad.
 *
 * The comparison is a prediction interval: a new value stands out when it lies further from the mean of the n earlier
 * values than t * s * sqrt(1 + 1/n), with s their spread and t from the Student distribution with n - 1 degrees of
 * freedom. Prediction intervals from a person's own earlier results are one of the two models in Coskun A, Sandberg S,
 * Unsal I, et al., "Personalized reference intervals - statistical approaches and considerations", Clin Chem Lab Med
 * 2022;60(4):629-635 (abstract only; it asks for at least five earlier results, here the gate is that of the normal
 * ranges and a short history widens the interval instead).
 *
 * A day has several values, so each one is tested at 1 - (1 - alpha)^(1/m). Sidak Z, "Rectangular confidence regions
 * for the means of multivariate normal distributions", J Am Stat Assoc 1967;62(318):626-633 (full text), shows that
 * limits set as if the values were independent stay conservative when they are correlated. Its proof covers known or
 * shared variances; with a separate estimated spread per value, and with values that are not normal or that carry over
 * from day to day, the bound is approximate, so a false-alarm simulation checks it on synthetic days. m is the number of
 * values a day can have, not the number this day has, so a finding does not go away when more values arrive.
 *
 * Steps, Load and HRV are skewed: a few high values are ordinary. Those are judged both as they are and on a log scale,
 * and the smaller distance counts, so a high value has to stand out on the log scale and a low one as it is.
 *
 * The spread has a floor per value, so a run of equal rounded numbers cannot make a small step look large.
 */

export const STAND_OUT_DAY_ALPHA = 0.03;
export const STAND_OUT_MAX = 5;

export interface StandOutReading<K extends string> {
  key: K;
  value: number;
  earlier: readonly number[];
  minSpread: number;
  skewed: boolean;
}

export interface StandOutFinding<K extends string> {
  key: K;
  direction: 'above' | 'below';
  distance: number;
}

export interface StandOutResult<K extends string> {
  /** The furthest ones, at most `STAND_OUT_MAX`. */
  findings: StandOutFinding<K>[];
  total: number;
}

const BETA_MAX_STEPS = 300;
const BETA_EPSILON = 1e-12;
const BETA_TINY = 1e-300;
const LANCZOS = [676.5203681218851, -1259.1392167224028, 771.3234287776531, -176.6150291621406, 12.507343278686905, -0.13857109526572012, 9.984369578019572e-6, 1.5056327351493116e-7] as const;
const LANCZOS_BASE = 0.9999999999998099;

function lnGamma(x: number): number {
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x);
  const z = x - 1;
  const t = z + LANCZOS.length - 0.5;
  const series = LANCZOS.reduce((sum, c, i) => sum + c / (z + i + 1), LANCZOS_BASE);
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(series);
}

function awayFromZero(x: number): number {
  return Math.abs(x) < BETA_TINY ? BETA_TINY : x;
}

function betaFraction(a: number, b: number, x: number): number {
  let c = 1;
  let d = 1 / awayFromZero(1 - ((a + b) * x) / (a + 1));
  let h = d;
  for (let m = 1; m <= BETA_MAX_STEPS; m++) {
    const even = (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m));
    d = 1 / awayFromZero(1 + even * d);
    c = awayFromZero(1 + even / c);
    h *= d * c;
    const odd = (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1));
    d = 1 / awayFromZero(1 + odd * d);
    c = awayFromZero(1 + odd / c);
    const step = d * c;
    h *= step;
    if (Math.abs(step - 1) < BETA_EPSILON) break;
  }
  return h;
}

function regularizedBeta(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (front * betaFraction(a, b, x)) / a : 1 - (front * betaFraction(b, a, 1 - x)) / b;
}

/** Chance that a Student t with `df` degrees of freedom lies further from zero than `t`, on either side. */
export function studentTwoSided(t: number, df: number): number {
  return regularizedBeta(df / 2, 0.5, df / (df + t * t));
}

export function perValueAlpha(valuesPerDay: number, dayAlpha: number = STAND_OUT_DAY_ALPHA): number {
  return valuesPerDay < 1 ? dayAlpha : 1 - (1 - dayAlpha) ** (1 / valuesPerDay);
}

function meanOf(values: readonly number[]): number {
  return values.reduce((sum, x) => sum + x, 0) / values.length;
}

function distanceOf(value: number, earlier: readonly number[], minSpread: number): number {
  const mean = meanOf(earlier);
  const sd = Math.sqrt(earlier.reduce((sum, x) => sum + (x - mean) ** 2, 0) / (earlier.length - 1));
  const spread = Math.max(sd, minSpread);
  return spread > 0 ? Math.abs(value - mean) / spread : 0;
}

/** The floor also keeps the logarithm away from zero, and stays the same step on the log scale. */
function logDistanceOf(value: number, earlier: readonly number[], minSpread: number): number {
  const scaled = (x: number): number => Math.log(Math.max(0, x) + minSpread);
  return distanceOf(scaled(value), earlier.map(scaled), minSpread / (Math.max(0, meanOf(earlier)) + minSpread));
}

export function standOuts<K extends string>(readings: readonly StandOutReading<K>[], valuesPerDay: number, dayAlpha: number = STAND_OUT_DAY_ALPHA): StandOutResult<K> {
  const alpha = perValueAlpha(valuesPerDay, dayAlpha);
  const found: StandOutFinding<K>[] = [];
  for (const { key, value, earlier, minSpread, skewed } of readings) {
    const n = earlier.length;
    if (n < 2) continue;
    const plain = distanceOf(value, earlier, minSpread);
    const distance = skewed && minSpread > 0 ? Math.min(plain, logDistanceOf(value, earlier, minSpread)) : plain;
    if (studentTwoSided(distance / Math.sqrt(1 + 1 / n), n - 1) >= alpha) continue;
    found.push({ key, direction: value > meanOf(earlier) ? 'above' : 'below', distance });
  }
  found.sort((a, b) => b.distance - a.distance);
  return { findings: found.slice(0, STAND_OUT_MAX), total: found.length };
}
