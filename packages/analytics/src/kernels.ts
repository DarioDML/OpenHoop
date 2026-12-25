import { hiddenLayer } from './hiddenLayer';
import { itemAt, noItem } from './guards';
import { dftPowers } from './spectrum';

export const CLASS_COUNT = 4;

/** One hidden layer and four outputs. Row h of `hiddenW` starts at h × inputs, row c of `outputW` at c × hidden units. */
export interface DenseNet {
  readonly hiddenW: Float64Array;
  readonly hiddenBias: Float64Array;
  readonly outputW: Float64Array;
  readonly outputBias: Float64Array;
}

/**
 * The inner loops of sleep staging and of the breathing rate, each over a whole night in one call, so an app can run them
 * in native code and cross into it a few times a night. An implementation must give the bits of `JS_KERNELS`: the same
 * additions in the same order, no fused multiply-add, no narrower floats. Stored health values depend on it.
 */
export interface NumericKernels {
  /** Four outputs before the softmax for each input row; `out` holds rows × 4 values and `inputs` rows × inputs. */
  logits(net: DenseNet, unit: number, inputs: Float64Array, out: Float64Array): void;
  /**
   * `dftPowers` for each series: `series` holds one row for each entry of `bins`, which says how many frequencies that row
   * needs. `out` has the same number of rows, and what lies past a row's `bins` is left as it was.
   */
  powers(series: Float64Array, cos: Float64Array, sin: Float64Array, bins: Int32Array, out: Float64Array): void;
}

function logits(net: DenseNet, unit: number, inputs: Float64Array, out: Float64Array): void {
  const { hiddenW, hiddenBias, outputW, outputBias } = net;
  const rows = out.length / CLASS_COUNT;
  const hiddenLen = hiddenBias.length;
  const inLen = inputs.length / rows;
  const o2 = hiddenLen + hiddenLen;
  const o3 = o2 + hiddenLen;
  const hidden = new Float64Array(hiddenLen);
  for (let k = 0; k < rows; k++) {
    hiddenLayer(hiddenW, hiddenBias, inputs.subarray(k * inLen, (k + 1) * inLen), inLen, hiddenLen, unit, hidden);
    let l0 = itemAt(outputBias, 0);
    let l1 = itemAt(outputBias, 1);
    let l2 = itemAt(outputBias, 2);
    let l3 = itemAt(outputBias, 3);
    for (let i = 0; i < hiddenLen; i++) {
      const x = hidden[i];
      const w0 = outputW[i];
      const w1 = outputW[hiddenLen + i];
      const w2 = outputW[o2 + i];
      const w3 = outputW[o3 + i];
      if (x === undefined || w0 === undefined || w1 === undefined || w2 === undefined || w3 === undefined) throw noItem(o3 + i, outputW.length);
      l0 += w0 * x;
      l1 += w1 * x;
      l2 += w2 * x;
      l3 += w3 * x;
    }
    const at = k * CLASS_COUNT;
    out[at] = l0 * unit;
    out[at + 1] = l1 * unit;
    out[at + 2] = l2 * unit;
    out[at + 3] = l3 * unit;
  }
}

function powers(series: Float64Array, cos: Float64Array, sin: Float64Array, bins: Int32Array, out: Float64Array): void {
  const rows = bins.length;
  const n = series.length / rows;
  const stride = out.length / rows;
  for (let r = 0; r < rows; r++) {
    dftPowers(series.subarray(r * n, (r + 1) * n), cos, sin, itemAt(bins, r), out.subarray(r * stride, (r + 1) * stride));
  }
}

export const JS_KERNELS: NumericKernels = { logits, powers };

let active: NumericKernels = JS_KERNELS;

export function numericKernels(): NumericKernels {
  return active;
}

/** Null goes back to JavaScript. */
export function setNumericKernels(kernels: NumericKernels | null): void {
  active = kernels ?? JS_KERNELS;
}
