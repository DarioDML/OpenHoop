import { JS_KERNELS } from '@openhoop/analytics';

import { checkedKernels, type NumericKernelsModule } from '@/data/numericKernels';

const NET = { hiddenW: Float64Array.of(1, 2, 3, 4), hiddenBias: Float64Array.of(0.5, -1), outputW: new Float64Array(8).fill(0.25), outputBias: Float64Array.of(1, 2, 3, 4) };
const INPUTS = Float64Array.of(0.1, 0.2, 0.3, 0.4);

function working(calls: string[]): NumericKernelsModule {
  return {
    logits: (hiddenW, hiddenBias, outputW, outputBias, unit, inputs, out) => {
      calls.push('logits');
      JS_KERNELS.logits({ hiddenW, hiddenBias, outputW, outputBias }, unit, inputs, out);
    },
    powers: (series, cos, sin, bins, out) => {
      calls.push('powers');
      JS_KERNELS.powers(series, cos, sin, bins, out);
    },
  };
}

function logitsOf(module: NumericKernelsModule | null): number[] {
  const out = new Float64Array(8);
  checkedKernels(module).logits(NET, 0.001, INPUTS, out);
  return [...out];
}

const EXPECTED = logitsOf(null);

describe('checkedKernels', () => {
  it('checks the native code once and then uses it', () => {
    const calls: string[] = [];
    const kernels = checkedKernels(working(calls));
    const out = new Float64Array(8);
    kernels.logits(NET, 0.001, INPUTS, out);
    expect([...out]).toEqual(EXPECTED);
    const afterCheck = calls.length;
    kernels.logits(NET, 0.001, INPUTS, out);
    expect(calls).toHaveLength(afterCheck + 1);
  });

  it('stays in JavaScript when a single last bit differs', () => {
    const calls: string[] = [];
    const good = working(calls);
    const off: NumericKernelsModule = {
      ...good,
      powers: (series, cos, sin, bins, out) => {
        good.powers(series, cos, sin, bins, out);
        out[1] = (out[1] ?? 0) * (1 + Number.EPSILON);
      },
    };
    expect(logitsOf(off)).toEqual(EXPECTED);
    const kernels = checkedKernels(off);
    kernels.logits(NET, 0.001, INPUTS, new Float64Array(8));
    const afterCheck = calls.length;
    kernels.logits(NET, 0.001, INPUTS, new Float64Array(8));
    expect(calls).toHaveLength(afterCheck);
  });

  it('stays in JavaScript when the native code gives 0 for -0', () => {
    const calls: string[] = [];
    const good = working(calls);
    const off: NumericKernelsModule = {
      ...good,
      logits: (...args) => {
        good.logits(...args);
        const out = args[6];
        out.forEach((v, i) => {
          out[i] = v + 0;
        });
      },
    };
    expect(logitsOf(off)).toEqual(EXPECTED);
    const kernels = checkedKernels(off);
    kernels.logits(NET, 0.001, INPUTS, new Float64Array(8));
    const afterCheck = calls.length;
    kernels.logits(NET, 0.001, INPUTS, new Float64Array(8));
    expect(calls).toHaveLength(afterCheck);
  });

  it('works out a call in JavaScript when the native code throws on it', () => {
    const good = working([]);
    let fail = false;
    const kernels = checkedKernels({
      ...good,
      logits: (...args) => {
        good.logits(...args);
        if (!fail) return;
        args[6].fill(7);
        throw new Error('native failure');
      },
    });
    kernels.logits(NET, 0.001, INPUTS, new Float64Array(8));
    fail = true;
    const out = new Float64Array(8);
    kernels.logits(NET, 0.001, INPUTS, out);
    expect([...out]).toEqual(EXPECTED);
  });
});
