import { describe, expect, it } from 'vitest';

import { WalkingStepCounter } from '../src';

const G = 4096;

interface Walk {
  hz: number;
  rateHz?: number;
  arm?: number;
  swing?: number;
}

function motion(t: number, { hz, rateHz = 100, arm = 0, swing = 0.12 }: Walk) {
  const zero = Array<number>(rateHz).fill(0);
  const z = zero.map((_, i) => {
    const at = t + i / rateHz;
    return Math.round(G * (1 + swing * Math.sin(2 * Math.PI * hz * at) + arm * Math.sin(Math.PI * hz * at)));
  });
  return { t, rateHz, accel: [zero, zero, z] as const };
}

function count(seconds: readonly number[], walk: Walk, counter = new WalkingStepCounter()): number {
  return seconds.reduce((total, t) => total + (counter.add(motion(t, walk), G) ?? 0), 0);
}

const minute = Array.from({ length: 60 }, (_, t) => t);

describe('walking steps from wrist motion', () => {
  it.each([25, 32, 50, 100])('counts two steps a second at %i Hz', (rateHz) => {
    expect(Math.abs(count(minute, { hz: 2, rateHz }) - 120)).toBeLessThanOrEqual(5);
  });

  it.each([1.2, 1.5, 1.8, 2, 2.2, 2.5])('does not halve the count for an arm swing as strong as the steps, at %d Hz', (hz) => {
    expect(Math.abs(count(minute, { hz, arm: 0.12 }) / (60 * hz) - 1)).toBeLessThan(0.05);
  });

  it('counts nothing on a still wrist and nothing twice', () => {
    const counter = new WalkingStepCounter();
    expect(count(minute, { hz: 2, swing: 0 }, counter)).toBe(0);
    expect(counter.add(motion(59, { hz: 2 }), G)).toBeNull();
    expect(counter.add(motion(10, { hz: 2 }), G)).toBeNull();
  });

  it('does not count a slow lift as walking', () => {
    expect(count(minute, { hz: 0.4 })).toBe(0);
  });

  it('leaves out missing seconds instead of filling them in', () => {
    const steps = count(minute.filter((t) => t < 20 || t >= 40), { hz: 2 });
    expect(Math.abs(steps - 80)).toBeLessThanOrEqual(5);
  });

  it('needs a few unbroken seconds before it counts', () => {
    expect(count([0, 1, 10, 11, 20, 21], { hz: 2 })).toBe(0);
  });

  it('refuses motion it cannot use', () => {
    const counter = new WalkingStepCounter();
    expect(counter.add({ ...motion(1, { hz: 2 }), rateHz: 0 }, G)).toBeNull();
    expect(counter.add(motion(2, { hz: 2 }), 0)).toBeNull();
    expect(counter.add({ t: 3, rateHz: 100, accel: [[], [], []] }, G)).toBeNull();
  });
});
