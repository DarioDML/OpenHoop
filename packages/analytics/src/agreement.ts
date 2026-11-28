export const COMPARISON_MIN_HELD_OUT = 10;
export const LOA_Z = 1.96;

export interface Series {
  ours: readonly number[];
  reference: readonly number[];
}

export interface Agreement {
  n: number;
  bias: number;
  sdDiff: number;
  loaLow: number;
  loaHigh: number;
  mae: number;
  ccc: number | null;
  zCcc: number | null;
}

function meanOf(values: readonly number[]): number {
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

function sampleSd(values: readonly number[]): number | null {
  if (values.length < 2) return null;
  const m = meanOf(values);
  let squares = 0;
  for (const v of values) squares += (v - m) ** 2;
  return Math.sqrt(squares / (values.length - 1));
}

export function concordance(x: readonly number[], y: readonly number[]): number | null {
  const n = Math.min(x.length, y.length);
  if (n < 2) return null;
  const xs = x.slice(0, n);
  const ys = y.slice(0, n);
  const mx = meanOf(xs);
  const my = meanOf(ys);
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = (xs[i] ?? 0) - mx;
    const dy = (ys[i] ?? 0) - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  const denominator = sxx / n + syy / n + (mx - my) ** 2;
  return denominator === 0 ? null : (2 * sxy) / n / denominator;
}

function standardised(values: readonly number[], fit: readonly number[]): number[] | null {
  const sd = sampleSd(fit);
  if (sd === null || sd === 0) return null;
  const m = meanOf(fit);
  return values.map((v) => (v - m) / sd);
}

export function agreement(heldOut: Series, fit: Series | null): Agreement | null {
  const n = Math.min(heldOut.ours.length, heldOut.reference.length);
  if (n < 2) return null;
  const ours = heldOut.ours.slice(0, n);
  const reference = heldOut.reference.slice(0, n);
  const differences = ours.map((v, i) => v - (reference[i] ?? 0));
  const bias = meanOf(differences);
  const sdDiff = sampleSd(differences) ?? 0;
  let zCcc: number | null = null;
  if (fit !== null) {
    const zOurs = standardised(ours, fit.ours);
    const zReference = standardised(reference, fit.reference);
    zCcc = zOurs === null || zReference === null ? null : concordance(zOurs, zReference);
  }
  return {
    n,
    bias,
    sdDiff,
    loaLow: bias - LOA_Z * sdDiff,
    loaHigh: bias + LOA_Z * sdDiff,
    mae: meanOf(differences.map(Math.abs)),
    ccc: concordance(ours, reference),
    zCcc,
  };
}

export function chronologicalSplit<T>(rows: readonly T[]): { fit: T[]; heldOut: T[] } {
  const cut = Math.floor((rows.length * 2) / 3);
  return { fit: rows.slice(0, cut), heldOut: rows.slice(cut) };
}

export function noWorse(candidate: Agreement | null, current: Agreement | null): boolean {
  if (candidate === null || current === null) return false;
  if (candidate.ccc === null || current.ccc === null || candidate.zCcc === null || current.zCcc === null) return false;
  return candidate.mae <= current.mae && candidate.ccc >= current.ccc && candidate.zCcc >= current.zCcc;
}
