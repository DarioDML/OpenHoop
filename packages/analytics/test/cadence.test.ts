import { describe, expect, it } from 'vitest';
import { CADENCE_BRISK_SPM, CADENCE_VIGOROUS_SPM, STEP_MODULUS, STEP_WRAP_MAX, cadenceMinutes, minuteCadence, stepDelta } from '../src';
import { sample } from './helpers';

const FROM = 1_764_000_000;

describe('cadence', () => {
  it('keeps the step counter rules', () => {
    expect([STEP_MODULUS, STEP_WRAP_MAX, CADENCE_BRISK_SPM, CADENCE_VIGOROUS_SPM]).toEqual([65_536, 4_096, 100, 130]);
    expect(stepDelta(10, 25)).toBe(15);
    expect(stepDelta(65_530, 4)).toBe(10);
    expect(stepDelta(30_000, 12)).toBe(12);
  });

  it('a counter rising 2 per second for 3 minutes reads 120 each minute', () => {
    const samples = Array.from({ length: 181 }, (_, i) => sample(FROM - 1 + i, { steps: 1_000 + 2 * i }));
    expect(minuteCadence(samples, FROM, FROM + 180)).toEqual([120, 120, 120]);
  });

  it('a minute without step values is null', () => {
    const samples = [
      ...Array.from({ length: 61 }, (_, i) => sample(FROM - 1 + i, { steps: 500 + i })),
      ...Array.from({ length: 60 }, (_, i) => sample(FROM + 60 + i, { hr: 80 })),
      ...Array.from({ length: 60 }, (_, i) => sample(FROM + 120 + i, { steps: 600 + 2 * i })),
    ];
    expect(minuteCadence(samples, FROM, FROM + 180)).toEqual([60, null, 118 + 40]);
  });

  it('a counter wrap inside a minute keeps its steps', () => {
    const samples = [sample(FROM - 1, { steps: 65_430 }), sample(FROM + 10, { steps: 65_530 }), sample(FROM + 20, { steps: 4 })];
    expect(minuteCadence(samples, FROM, FROM + 60)).toEqual([110]);
  });

  it('cadenceMinutes counts 100 and 130 inclusively', () => {
    expect(cadenceMinutes([99, 100, 129, 130, 160, null, 0])).toEqual({ brisk: 4, vigorous: 2, measured: 6 });
    expect(cadenceMinutes([])).toEqual({ brisk: 0, vigorous: 0, measured: 0 });
  });
});
