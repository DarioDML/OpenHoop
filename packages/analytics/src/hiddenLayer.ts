import { noItem } from './guards';

/**
 * One rectified hidden layer: `hidden[h] = max(0, unit * (bias[h] + sum(weights[h * inLen + i] * input[i])))`.
 *
 * This is the innermost loop of sleep staging, some 14 million weights a night, so the ranges are checked once here and the
 * reads inside are asserted. Four rows share each pass; every sum still adds its terms in input order. One counter gives all
 * positions: a counter for each row made sleep staging up to 12% slower with a JIT.
 */
export function hiddenLayer(weights: Float64Array, bias: Float64Array, input: Float64Array, inLen: number, hiddenLen: number, unit: number, hidden: Float64Array): void {
  if (input.length < inLen) throw noItem(inLen - 1, input.length);
  if (bias.length < hiddenLen) throw noItem(hiddenLen - 1, bias.length);
  if (hidden.length < hiddenLen) throw noItem(hiddenLen - 1, hidden.length);
  if (weights.length < hiddenLen * inLen) throw noItem(hiddenLen * inLen - 1, weights.length);
  const in2 = inLen + inLen;
  const in3 = in2 + inLen;
  let h = 0;
  for (; h + 3 < hiddenLen; h += 4) {
    let s0 = bias[h] as number;
    let s1 = bias[h + 1] as number;
    let s2 = bias[h + 2] as number;
    let s3 = bias[h + 3] as number;
    const base = h * inLen;
    const rowEnd = base + inLen;
    for (let w = base; w < rowEnd; w++) {
      const x = input[w - base] as number;
      s0 += (weights[w] as number) * x;
      s1 += (weights[w + inLen] as number) * x;
      s2 += (weights[w + in2] as number) * x;
      s3 += (weights[w + in3] as number) * x;
    }
    const v0 = s0 * unit;
    const v1 = s1 * unit;
    const v2 = s2 * unit;
    const v3 = s3 * unit;
    hidden[h] = v0 > 0 ? v0 : 0;
    hidden[h + 1] = v1 > 0 ? v1 : 0;
    hidden[h + 2] = v2 > 0 ? v2 : 0;
    hidden[h + 3] = v3 > 0 ? v3 : 0;
  }
  for (; h < hiddenLen; h++) {
    let s = bias[h] as number;
    const base = h * inLen;
    for (let i = 0; i < inLen; i++) s += (weights[base + i] as number) * (input[i] as number);
    const v = s * unit;
    hidden[h] = v > 0 ? v : 0;
  }
}
