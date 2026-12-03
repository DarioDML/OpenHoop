import { describe, expect, it } from 'vitest';
import {
  SRI_REFERENCE,
  STEPS_CURVE,
  activityYears,
  effectiveAge,
  exposureYears,
  hazardAt,
  restingHrYears,
  sleepYears,
  sriYears,
  stepsYears,
  strengthYears,
  weightedMinutesYears,
  yearsFor,
} from '../src';
import type { ExposureInputs } from '../src';

const NOTHING: ExposureInputs = { ageYears: 40, sleepHours: null, sri: null, steps: null, weightedMinutes: null, strengthMinutes: null, restingHr: null };

describe('hazard ratio to years', () => {
  it('worked example: a hazard ratio of 4.04 is 14 years (Khaw 2008, Spiegelhalter 2016)', () => {
    expect(yearsFor(4.04, 1)).toBeCloseTo(14.0, 1);
    expect(yearsFor(1, 1)).toBe(0);
  });

  it('is exact at published points, geometric between them and flat outside', () => {
    expect(hazardAt(STEPS_CURVE, 5801)).toBe(0.6);
    expect(hazardAt(STEPS_CURVE, (5801 + 7842) / 2)).toBeCloseTo(Math.sqrt(0.6 * 0.55), 12);
    expect(hazardAt(STEPS_CURVE, 100)).toBe(1);
    expect(hazardAt(STEPS_CURVE, 30_000)).toBe(0.47);
    expect(hazardAt([], 5)).toBe(1);
  });
});

describe('exposure curves', () => {
  it('give no years at the reference', () => {
    expect(sleepYears(7)).toBe(0);
    expect(sriYears(SRI_REFERENCE)).toBeCloseTo(0, 12);
    expect(stepsYears(8000, 30)).toBeCloseTo(0, 12);
    expect(stepsYears(6000, 65)).toBeCloseTo(0, 12);
    expect(weightedMinutesYears(150)).toBeCloseTo(0, 12);
    expect(restingHrYears(65)).toBeCloseTo(0, 12);
  });

  it('sleep: 0.58 years per hour under seven, nothing above, and no more below four hours', () => {
    expect(sleepYears(6)).toBeCloseTo(10 * Math.log(1.06), 9);
    expect(sleepYears(9.5)).toBe(0);
    expect(sleepYears(2)).toBeCloseTo(sleepYears(4), 12);
  });

  it('sleep regularity: the least regular fifth is 2.9 years, the most regular 0.7 years the other way', () => {
    expect(sriYears(50)).toBeCloseTo(10 * Math.log(1 / 0.75), 9);
    expect(sriYears(95)).toBeCloseTo(10 * Math.log(0.7 / 0.75), 9);
    expect(sriYears(78)).toBeGreaterThan(0);
  });

  it('steps: the lowest quartile is 6.1 years against 8000, and from 60 the curve stops at 7842', () => {
    expect(stepsYears(3553, 40)).toBeCloseTo(6.06, 2);
    expect(stepsYears(12_000, 40)).toBeLessThan(0);
    expect(stepsYears(12_000, 70)).toBeCloseTo(stepsYears(7842, 70), 12);
    expect(stepsYears(7000, 70)).toBeLessThan(0);
  });

  it('activity minutes: none is 3 years against 150 a week and the gain ends at 625', () => {
    expect(weightedMinutesYears(0)).toBeCloseTo(2.97, 2);
    expect(weightedMinutesYears(2000)).toBeCloseTo(weightedMinutesYears(625), 12);
  });

  it('strength: none is 1.6 years, and more than 40 minutes counts like 40', () => {
    expect(strengthYears(0)).toBeCloseTo(10 * Math.log(1 / 0.85), 9);
    expect(strengthYears(40)).toBeCloseTo(10 * Math.log(0.83 / 0.85), 9);
    expect(strengthYears(200)).toBe(strengthYears(40));
  });

  it('resting heart rate: 0.86 years per 10 beats, counted between 45 and 95', () => {
    expect(restingHrYears(75)).toBeCloseTo(0.86, 2);
    expect(restingHrYears(55)).toBeCloseTo(-0.86, 2);
    expect(restingHrYears(30)).toBe(restingHrYears(45));
    expect(restingHrYears(140)).toBe(restingHrYears(95));
  });
});

describe('activity from steps or minutes', () => {
  it('counts the one that gives the fewer years', () => {
    expect(activityYears(3000, 400, 30)).toEqual({ years: weightedMinutesYears(400), basis: 'minutes' });
    expect(activityYears(12_000, 30, 30)).toEqual({ years: stepsYears(12_000, 30), basis: 'steps' });
    expect(activityYears(9000, null, 30)).toEqual({ years: stepsYears(9000, 30), basis: 'steps' });
    expect(activityYears(null, 90, 30)).toEqual({ years: weightedMinutesYears(90), basis: 'minutes' });
    expect(activityYears(null, null, 30)).toBeNull();
  });

  it('does not jump where the two cross', () => {
    let previous = activityYears(3000, 100, 30)?.years ?? 0;
    for (let steps = 3010; steps <= 12_000; steps += 10) {
      const now = activityYears(steps, 100, 30)?.years ?? 0;
      expect(Math.abs(now - previous)).toBeLessThan(0.05);
      previous = now;
    }
  });
});

describe('effective age', () => {
  it('adds the years of every exposure to the age', () => {
    const result = effectiveAge({ ageYears: 40, sleepHours: 6, sri: 85.24, steps: 5801, weightedMinutes: 20, strengthMinutes: 0, restingHr: 75 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.exposures.map((e) => e.id)).toEqual(['sleepDuration', 'sleepRegularity', 'activity', 'strength', 'restingHr']);
    const expected = sleepYears(6) + sriYears(85.24) + stepsYears(5801, 40) + strengthYears(0) + restingHrYears(75);
    expect(result.years).toBeCloseTo(expected, 12);
    expect(result.age).toBeCloseTo(40 + expected, 12);
  });

  it('gives your own age when every target is met', () => {
    const result = effectiveAge({ ageYears: 33, sleepHours: 7.5, sri: SRI_REFERENCE, steps: 8000, weightedMinutes: 150, strengthMinutes: null, restingHr: 65 });
    expect(result.ok && result.age).toBeCloseTo(33, 9);
  });

  it('needs three exposures and adds nothing for a missing one', () => {
    const two = effectiveAge({ ...NOTHING, sleepHours: 6, restingHr: 70 });
    expect(two).toMatchObject({ ok: false, reason: 'too-few' });
    expect(two.exposures).toHaveLength(2);
    expect(exposureYears(NOTHING)).toEqual([]);
    expect(effectiveAge({ ...NOTHING, sleepHours: 8, steps: 8000, restingHr: 65 })).toMatchObject({ ok: true, years: 0 });
  });

  it('ignores values that are not numbers', () => {
    expect(exposureYears({ ...NOTHING, sleepHours: Number.NaN, steps: -5, sri: Number.POSITIVE_INFINITY })).toEqual([]);
  });
});
