import { describe, expect, it } from 'vitest';
import {
  ALGO,
  CANDIDATE_ALGO,
  DEFAULT_CALIBRATION,
  DSE_LOAD_MODEL,
  LOAD_HR_HEADROOM_BPM,
  LOAD_MAX,
  SIGMOID_LOAD_K,
  SIGMOID_LOAD_MODEL,
  activityLoad,
  dayDose,
  dayLoad,
  defaultScaleDose,
  doseFromSigmoidLoad,
  loadFromSum,
  loadModelFor,
  loadSum,
  minuteLoadTerm,
  projectDayLoad,
  sigmoidLoadFromDose,
  sigmoidLoadRate,
  sigmoidMinuteDose,
  sigmoidReserve,
  sumFromLoad,
} from '../src/index';

const REST = 60;
const MAX = 190;

function day(parts: readonly [minutes: number, hr: number][]): number[] {
  return parts.flatMap(([minutes, hr]) => Array.from({ length: minutes }, () => hr));
}

describe('load spike headroom', () => {
  it('is 3 bpm', () => {
    expect(LOAD_HR_HEADROOM_BPM).toBe(3);
  });

  it('counts heart rate up to max + 3 as measured', () => {
    expect(minuteLoadTerm(MAX + 2, REST, MAX)).toBeLessThan(minuteLoadTerm(MAX + 3, REST, MAX));
  });

  it('caps a spike above max + 3 at the max + 3 term', () => {
    const cap = minuteLoadTerm(MAX + 3, REST, MAX);
    expect(minuteLoadTerm(MAX + 4, REST, MAX)).toBe(cap);
    expect(minuteLoadTerm(250, REST, MAX)).toBe(cap);
    expect(minuteLoadTerm(1_000, REST, MAX)).toBe(cap);
  });

  it('keeps a whole day of optical spikes from reaching more than the capped day', () => {
    const steady = day([
      [1380, 70],
      [60, MAX + 3],
    ]);
    const spiky = day([
      [1380, 70],
      [60, 240],
    ]);
    expect(loadSum(spiky, REST, MAX).sum).toBe(loadSum(steady, REST, MAX).sum);
  });

  it('leaves minutes at or below max unchanged', () => {
    const c = DEFAULT_CALIBRATION;
    const ref = c.loadReferenceRestBpm + ((150 - REST) * (c.loadReferenceMaxBpm - c.loadReferenceRestBpm)) / (MAX - REST);
    expect(minuteLoadTerm(150, REST, MAX)).toBeCloseTo(Math.exp(c.loadRate * (ref - c.loadPivotBpm)), 12);
  });
});

describe('sigmoid load reserve and rate', () => {
  it('measures reserve against max + 3 and clamps to 0..1', () => {
    expect(sigmoidReserve(REST, REST, MAX)).toBe(0);
    expect(sigmoidReserve(40, REST, MAX)).toBe(0);
    expect(sigmoidReserve(MAX + 3, REST, MAX)).toBe(1);
    expect(sigmoidReserve(240, REST, MAX)).toBe(1);
    expect(sigmoidReserve(REST + 0.5 * (MAX + 3 - REST), REST, MAX)).toBeCloseTo(0.5, 12);
  });

  it('returns 0 reserve when the reference is unusable', () => {
    expect(sigmoidReserve(150, 190, 180)).toBe(0);
  });

  it('is zero at or below 30% reserve', () => {
    const at30 = REST + 0.3 * (MAX + 3 - REST);
    expect(sigmoidLoadRate(at30 - 0.01, REST, MAX)).toBe(0);
    expect(sigmoidLoadRate(REST + 10, REST, MAX)).toBe(0);
    expect(sigmoidLoadRate(at30 + 0.5, REST, MAX)).toBeGreaterThan(0);
  });

  it('follows 16 / (exp((1 - reserve) / 0.15) + 1)', () => {
    const h = REST + 0.8 * (MAX + 3 - REST);
    expect(sigmoidLoadRate(h, REST, MAX)).toBeCloseTo(16 / (Math.exp(0.2 / 0.15) + 1), 12);
    expect(sigmoidLoadRate(MAX + 3, REST, MAX)).toBeCloseTo(8, 12);
  });

  it('never grows past the max + 3 rate however high the spike', () => {
    expect(sigmoidLoadRate(400, REST, MAX)).toBe(sigmoidLoadRate(MAX + 3, REST, MAX));
  });

  it('is monotonic in heart rate', () => {
    let last = -1;
    for (let h = 40; h <= 220; h++) {
      const rate = sigmoidLoadRate(h, REST, MAX);
      expect(rate).toBeGreaterThanOrEqual(last);
      last = rate;
    }
  });

  it('turns one minute into 60 × rate / 691 200', () => {
    expect(sigmoidMinuteDose(MAX + 3, REST, MAX)).toBeCloseTo((60 * 8) / 691_200, 15);
  });
});

describe('sigmoid dose mapping', () => {
  it('maps 0 and less to 0', () => {
    expect(sigmoidLoadFromDose(0)).toBe(0);
    expect(sigmoidLoadFromDose(-1)).toBe(0);
    expect(sigmoidLoadFromDose(Number.NaN)).toBe(0);
  });

  it('approaches 21 and never exceeds it', () => {
    expect(sigmoidLoadFromDose(1)).toBeLessThanOrEqual(LOAD_MAX);
    expect(sigmoidLoadFromDose(Number.POSITIVE_INFINITY)).toBe(LOAD_MAX);
    expect(sigmoidLoadFromDose(0.01)).toBeCloseTo(21 * (1 - Math.exp(-SIGMOID_LOAD_K * 0.01)), 12);
  });

  it('is concave: each extra unit of dose adds less', () => {
    const step = 0.002;
    let lastGain = Number.POSITIVE_INFINITY;
    for (let d = 0; d < 0.05; d += step) {
      const gain = sigmoidLoadFromDose(d + step) - sigmoidLoadFromDose(d);
      expect(gain).toBeLessThan(lastGain);
      lastGain = gain;
    }
  });

  it('has an exact inverse', () => {
    for (const load of [0.5, 4, 10, 15, 20, 20.9]) {
      expect(sigmoidLoadFromDose(doseFromSigmoidLoad(load))).toBeCloseTo(load, 10);
    }
    for (const dose of [0.0005, 0.005, 0.02]) {
      expect(doseFromSigmoidLoad(sigmoidLoadFromDose(dose))).toBeCloseTo(dose, 12);
    }
  });

  it('inverts the ends: 0 at 0, infinite dose at 21', () => {
    expect(doseFromSigmoidLoad(0)).toBe(0);
    expect(doseFromSigmoidLoad(-2)).toBe(0);
    expect(doseFromSigmoidLoad(Number.NaN)).toBe(0);
    expect(doseFromSigmoidLoad(LOAD_MAX)).toBe(Number.POSITIVE_INFINITY);
    expect(doseFromSigmoidLoad(30)).toBe(Number.POSITIVE_INFINITY);
  });

  it('puts an hour at about 70% reserve near where the current model puts it', () => {
    const minutes = day([
      [1380, 70],
      [60, 150],
    ]);
    const current = dayLoad(minutes, REST, MAX);
    const sigmoid = dayLoad(minutes, REST, MAX, DEFAULT_CALIBRATION, SIGMOID_LOAD_MODEL);
    expect(current.ok && sigmoid.ok).toBe(true);
    if (current.ok && sigmoid.ok) expect(Math.abs(sigmoid.value - current.value)).toBeLessThan(1);
  });
});

describe('load models', () => {
  it('picks a model by algo and falls back to the current one', () => {
    expect(loadModelFor(ALGO.load)).toBe(DSE_LOAD_MODEL);
    expect(loadModelFor(CANDIDATE_ALGO.load)).toBe(SIGMOID_LOAD_MODEL);
    expect(loadModelFor('load.unknown@9')).toBe(DSE_LOAD_MODEL);
    expect(loadModelFor(undefined)).toBe(DSE_LOAD_MODEL);
    expect(loadModelFor(null)).toBe(DSE_LOAD_MODEL);
  });

  it('labels sigmoid outcomes with the candidate algo', () => {
    const minutes = day([[1440, 70]]);
    expect(dayLoad(minutes, REST, MAX, DEFAULT_CALIBRATION, SIGMOID_LOAD_MODEL)).toEqual({ ok: true, value: 0, coverage: 1, algo: CANDIDATE_ALGO.load });
    expect(dayLoad(minutes.slice(0, 100), REST, MAX, DEFAULT_CALIBRATION, SIGMOID_LOAD_MODEL)).toEqual({ ok: false, reason: 'low-coverage', algo: CANDIDATE_ALGO.load });
    expect(dayDose(minutes, REST, REST, DEFAULT_CALIBRATION, SIGMOID_LOAD_MODEL)).toEqual({ ok: false, reason: 'missing-signal', algo: CANDIDATE_ALGO.load });
  });

  it('keeps the sigmoid day load monotonic in every minute and within 0..21', () => {
    const base = day([
      [1200, 70],
      [240, 160],
    ]);
    const first = dayLoad(base, REST, MAX, DEFAULT_CALIBRATION, SIGMOID_LOAD_MODEL);
    if (!first.ok) throw new Error('expected a load');
    const bumped = base.map((h, i) => (i % 7 === 0 ? h + 30 : h));
    const second = dayLoad(bumped, REST, MAX, DEFAULT_CALIBRATION, SIGMOID_LOAD_MODEL);
    expect(second.ok && second.value).toBeGreaterThanOrEqual(first.value);
    const maxed = dayLoad(day([[1440, 300]]), REST, MAX, DEFAULT_CALIBRATION, SIGMOID_LOAD_MODEL);
    expect(maxed.ok && maxed.value).toBeLessThanOrEqual(LOAD_MAX);
  });

  it('gives the default-scale dose: unchanged for the current model, converted for the sigmoid one', () => {
    expect(defaultScaleDose(DSE_LOAD_MODEL, 1234)).toBe(1234);
    const dose = 0.008;
    const converted = defaultScaleDose(SIGMOID_LOAD_MODEL, dose);
    expect(loadFromSum(converted)).toBeCloseTo(sigmoidLoadFromDose(dose), 9);
    expect(converted).toBeCloseTo(sumFromLoad(sigmoidLoadFromDose(dose)), 9);
  });

  it('runs activity load and day projection through the chosen model', () => {
    const minutes = Array.from({ length: 30 }, () => 170);
    const current = activityLoad(minutes, 1800, REST, MAX);
    const sigmoid = activityLoad(minutes, 1800, REST, MAX, DEFAULT_CALIBRATION, SIGMOID_LOAD_MODEL);
    expect(current.ok && current.algo).toBe(ALGO.load);
    expect(sigmoid.ok && sigmoid.algo).toBe(CANDIDATE_ALGO.load);
    const points = Array.from({ length: 1800 }, (_, i) => ({ t: 1_000 + i, hr: 170 }));
    const segments = [{ start: 1_000, end: 2_800 }];
    const projected = projectDayLoad(5, 0, points, segments, REST, MAX, DEFAULT_CALIBRATION, SIGMOID_LOAD_MODEL);
    const added = loadSum(Array.from({ length: 30 }, () => 170), REST, MAX, DEFAULT_CALIBRATION, SIGMOID_LOAD_MODEL).sum;
    expect(projected).toBeCloseTo(sigmoidLoadFromDose(doseFromSigmoidLoad(5) + added), 9);
    expect(projectDayLoad(LOAD_MAX, 0, points, segments, REST, MAX, DEFAULT_CALIBRATION, SIGMOID_LOAD_MODEL)).toBe(LOAD_MAX);
  });
});
