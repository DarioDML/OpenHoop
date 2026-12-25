import { requireOptionalNativeModule } from 'expo';
import { JS_KERNELS, setNumericKernels, type DenseNet, type NumericKernels } from '@openhoop/analytics';

export interface NumericKernelsModule {
  logits(hiddenW: Float64Array, hiddenBias: Float64Array, outputW: Float64Array, outputBias: Float64Array, unit: number, inputs: Float64Array, out: Float64Array): void;
  powers(series: Float64Array, cos: Float64Array, sin: Float64Array, bins: Int32Array, out: Float64Array): void;
}

const PROBE_ROWS = 24;
const PROBE_INPUTS = 7;
const PROBE_HIDDEN = 6;
const PROBE_BINS = 5;
const EDGE_VALUES = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -0, 0, 5e-324, -2.2e-310, 1.7e308, -1.7e308] as const;

/** A view on part of a larger buffer, as the engine passes them too. */
function view(values: Float64Array): Float64Array {
  const buffer = new Float64Array(values.length + 5);
  buffer.set(values, 3);
  return buffer.subarray(3, 3 + values.length);
}

function randomValues(seed: number): (length: number, edges: boolean) => Float64Array {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const value = (edges: boolean): number =>
    edges && next() < 0.02 ? (EDGE_VALUES[Math.floor(next() * EDGE_VALUES.length)] ?? 0) : (next() * 2 - 1) * 10 ** Math.floor(next() * 6 - 3);
  return (length, edges) => view(Float64Array.from({ length }, () => value(edges)));
}

/** The same values, with -0 apart from 0. One NaN is as good as another: no calculation can tell them apart. */
export function sameValues(a: Float64Array, b: Float64Array): boolean {
  return a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
}

/** Nothing gets through the hidden layer, so every output is -0: random values hardly ever give one. */
const NEGATIVE_ZERO_NET: DenseNet = {
  hiddenW: new Float64Array(PROBE_HIDDEN * PROBE_INPUTS),
  hiddenBias: new Float64Array(PROBE_HIDDEN).fill(-1),
  outputW: new Float64Array(PROBE_HIDDEN * 4).fill(-1),
  outputBias: new Float64Array(4).fill(-0),
};

function keepsNegativeZero(native: NumericKernels): boolean {
  const out = new Float64Array(4);
  native.logits(NEGATIVE_ZERO_NET, 0.001, new Float64Array(PROBE_INPUTS), out);
  return sameValues(out, new Float64Array(4).fill(-0));
}

function matches(native: NumericKernels): boolean {
  if (!keepsNegativeZero(native)) return false;
  for (const edges of [false, true]) {
    const values = randomValues(edges ? 2 : 1);
    const net: DenseNet = {
      hiddenW: values(PROBE_HIDDEN * PROBE_INPUTS, edges),
      hiddenBias: values(PROBE_HIDDEN, edges),
      outputW: values(PROBE_HIDDEN * 4, edges),
      outputBias: values(4, edges),
    };
    const inputs = values(PROBE_ROWS * PROBE_INPUTS, edges);
    const series = values(PROBE_ROWS * PROBE_INPUTS, edges);
    const cos = values(PROBE_BINS * PROBE_INPUTS, false);
    const sin = values(PROBE_BINS * PROBE_INPUTS, false);
    const bins = Int32Array.from({ length: PROBE_ROWS }, (_, i) => i % (PROBE_BINS + 1));
    const run = (kernels: NumericKernels): [Float64Array, Float64Array] => {
      const logits = view(new Float64Array(PROBE_ROWS * 4));
      const powers = view(new Float64Array(PROBE_ROWS * PROBE_BINS).fill(-1));
      kernels.logits(net, 0.001, inputs, logits);
      kernels.powers(series, cos, sin, bins, powers);
      return [logits, powers];
    };
    const [logits, powers] = run(native);
    const [expectedLogits, expectedPowers] = run(JS_KERNELS);
    if (!sameValues(logits, expectedLogits) || !sameValues(powers, expectedPowers)) return false;
  }
  return true;
}

/** Runs the engine's inner loops in native code once they give the same bits as the JavaScript ones, and in JavaScript otherwise. */
export function checkedKernels(module: NumericKernelsModule | null): NumericKernels {
  if (module === null) return JS_KERNELS;
  const native: NumericKernels = {
    logits: (net, unit, inputs, out) => module.logits(net.hiddenW, net.hiddenBias, net.outputW, net.outputBias, unit, inputs, out),
    powers: (series, cos, sin, bins, out) => module.powers(series, cos, sin, bins, out),
  };
  let usable: boolean | null = null;
  const works = (): boolean => {
    try {
      return matches(native);
    } catch {
      return false;
    }
  };
  const run = (call: (kernels: NumericKernels) => void): void => {
    usable ??= works();
    if (!usable) return call(JS_KERNELS);
    try {
      call(native);
    } catch {
      call(JS_KERNELS);
    }
  };
  return {
    logits: (net, unit, inputs, out) => run((k) => k.logits(net, unit, inputs, out)),
    powers: (series, cos, sin, bins, out) => run((k) => k.powers(series, cos, sin, bins, out)),
  };
}

export function installNativeKernels(): void {
  setNumericKernels(checkedKernels(requireOptionalNativeModule<NumericKernelsModule>('OpenHoopNumericKernels')));
}
