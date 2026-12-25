import { afterEach, describe, expect, it } from 'vitest';
import { classifyStages, classifyStagesV3, respiratoryRate, respiratoryRateV2, setNumericKernels } from '../src/index';
import type { DenseNet, NumericKernels, Sample } from '../src/index';
import { JS_KERNELS, numericKernels } from '../src/kernels';

const EDGES = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -0, 0, 5e-324, -2.2e-310, 1.7e308, -1.7e308];

function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function values(next: () => number, length: number, edgeShare: number): Float64Array {
  return Float64Array.from({ length }, () => (next() < edgeShare ? (EDGES[Math.floor(next() * EDGES.length)] ?? 0) : (next() * 2 - 1) * 10 ** Math.floor(next() * 8 - 4)));
}

/** The textbook loops, one row and one sum at a time: the order every implementation has to keep. */
const PLAIN: NumericKernels = {
  logits({ hiddenW, hiddenBias, outputW, outputBias }, unit, inputs, out) {
    const rows = out.length / 4;
    const inLen = inputs.length / rows;
    for (let k = 0; k < rows; k++) {
      const hidden = Array.from(hiddenBias, (bias, h) => {
        let sum = bias;
        for (let i = 0; i < inLen; i++) sum += (hiddenW[h * inLen + i] ?? 0) * (inputs[k * inLen + i] ?? 0);
        const v = sum * unit;
        return v > 0 ? v : 0;
      });
      for (let c = 0; c < 4; c++) {
        let sum = outputBias[c] ?? 0;
        for (let h = 0; h < hidden.length; h++) sum += (outputW[c * hidden.length + h] ?? 0) * (hidden[h] ?? 0);
        out[k * 4 + c] = sum * unit;
      }
    }
  },
  powers(series, cos, sin, bins, out) {
    const n = series.length / bins.length;
    const stride = out.length / bins.length;
    bins.forEach((count, r) => {
      for (let f = 0; f < count; f++) {
        let re = 0;
        let im = 0;
        for (let m = 0; m < n; m++) {
          re += (series[r * n + m] ?? 0) * (cos[f * n + m] ?? 0);
          im += (series[r * n + m] ?? 0) * (sin[f * n + m] ?? 0);
        }
        out[r * stride + f] = re * re + im * im;
      }
    });
  },
};

describe('JS_KERNELS', () => {
  it.each([0, 0.001, 0.05])('gives the bits of the plain loops with a share of %f odd values', (edgeShare) => {
    const next = random(7);
    for (let round = 0; round < 40; round++) {
      const rows = 1 + Math.floor(next() * 6);
      const inLen = 1 + Math.floor(next() * 40);
      const hiddenLen = 1 + Math.floor(next() * 11);
      const net: DenseNet = {
        hiddenW: values(next, hiddenLen * inLen, edgeShare),
        hiddenBias: values(next, hiddenLen, edgeShare),
        outputW: values(next, hiddenLen * 4, edgeShare),
        outputBias: values(next, 4, edgeShare),
      };
      const inputs = values(next, rows * inLen, edgeShare);
      const got = new Float64Array(rows * 4);
      const wanted = new Float64Array(rows * 4);
      JS_KERNELS.logits(net, 0.001, inputs, got);
      PLAIN.logits(net, 0.001, inputs, wanted);
      expect([...got]).toEqual([...wanted]);

      const count = 1 + Math.floor(next() * 9);
      const cos = values(next, count * inLen, 0);
      const sin = values(next, count * inLen, 0);
      const bins = Int32Array.from({ length: rows }, () => Math.floor(next() * (count + 1)));
      const gotPowers = new Float64Array(rows * count).fill(-1);
      const wantedPowers = new Float64Array(rows * count).fill(-1);
      JS_KERNELS.powers(inputs, cos, sin, bins, gotPowers);
      PLAIN.powers(inputs, cos, sin, bins, wantedPowers);
      expect([...gotPowers]).toEqual([...wantedPowers]);
    }
  });
});

function night(seconds: number): Sample[] {
  const next = random(11);
  return Array.from({ length: seconds }, (_, t) => {
    const breath = Math.sin((2 * Math.PI * t) / 4.1) * 40;
    return { t, hr: 52 + Math.round(6 * Math.sin(t / 900) + next() * 3), rr: [1050 + Math.round(breath + next() * 20)], steps: 0, skinTempC: 34, spo2Raw: null, state: 'SLEEP', motionG: next() < 0.03 ? next() * 0.2 : next() * 0.004, auxTempC: null };
  });
}

describe('setNumericKernels', () => {
  afterEach(() => setNumericKernels(null));

  it('gives the same night through the plain loops, in a few calls', () => {
    const samples = night(5 * 3600);
    const spans = [{ onset: 0, offset: 5 * 3600 - 1 }];
    const period = { onset: 0, offset: 5 * 3600 - 1, asleepS: 5 * 3600, inBedS: 5 * 3600, hrMin: 50, hrMean: 55 };
    const rest = { ...period, periods: [period], asleepS: 5 * 3600, inBedS: 5 * 3600 };
    const all = (): unknown[] => [classifyStages(samples, spans), classifyStagesV3(samples, spans), respiratoryRate(samples, rest), respiratoryRateV2(samples, rest)];
    const expected = all();
    let calls = 0;
    setNumericKernels({
      logits: (...args) => (calls++, PLAIN.logits(...args)),
      powers: (...args) => (calls++, PLAIN.powers(...args)),
    });
    expect(all()).toEqual(expected);
    expect(calls).toBeGreaterThan(4);
    expect(calls).toBeLessThan(20);
    setNumericKernels(null);
    expect(numericKernels()).toBe(JS_KERNELS);
  });
});
