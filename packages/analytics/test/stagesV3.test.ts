import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALGO, CANDIDATE_ALGO, STAGE_EPOCH_S, STAGE_V3_VALIDATION, STAGE_VALIDATION, classifyStages, classifyStagesV3, stageTraceV3, stageValidationOf } from '../src';
import type { Sample, SleepStage, StageSpan } from '../src';
import { sample } from './helpers';

type Rows = (number | null)[][];

interface Fixture {
  hr: (number | null)[];
  motion: (number | null)[];
  beats: [number, number][];
  featureEpochs: number[];
  features: Rows;
  firstLogP: Rows;
  secondFeatures: Rows;
  posterior: number[][];
  stages: (SleepStage | null)[];
  featuresWithoutBeats: Rows;
  firstLogPWithoutBeats: Rows;
  secondFeaturesWithoutBeats: Rows;
  posteriorWithoutBeats: number[][];
  stagesWithoutBeats: (SleepStage | null)[];
}

const fixture = JSON.parse(readFileSync(new URL('./fixtures/stages-v3-parity.json', import.meta.url), 'utf8')) as Fixture;
const T0 = 1_764_000_000;
const TOL = 1e-6;

const beatsAt = new Map<number, number[]>();
for (const [second, rr] of fixture.beats) beatsAt.set(second, [...(beatsAt.get(second) ?? []), rr]);

function nightSamples(beats = true): Sample[] {
  return fixture.hr.map((hr, i) =>
    sample(T0 + i, { hr, rr: beats ? (beatsAt.get(i) ?? []) : [], motionG: fixture.motion[i] ?? null, state: 'SLEEP' }),
  );
}

const epochs = Math.floor(fixture.hr.length / STAGE_EPOCH_S);
const span: StageSpan = { onset: T0, offset: T0 + fixture.hr.length - 1 };

function close(actual: readonly number[], expected: readonly (number | null)[]): void {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((v, i) => {
    const e = expected[i] ?? null;
    if (e === null) expect(v).toBeNaN();
    else expect(Math.abs(v - e)).toBeLessThan(TOL);
  });
}

const variants = [
  {
    name: 'with beats',
    beats: true,
    features: fixture.features,
    firstLogP: fixture.firstLogP,
    secondFeatures: fixture.secondFeatures,
    posterior: fixture.posterior,
    stages: fixture.stages,
  },
  {
    name: 'without beats',
    beats: false,
    features: fixture.featuresWithoutBeats,
    firstLogP: fixture.firstLogPWithoutBeats,
    secondFeatures: fixture.secondFeaturesWithoutBeats,
    posterior: fixture.posteriorWithoutBeats,
    stages: fixture.stagesWithoutBeats,
  },
];

describe.each(variants)('sleep stages v3, parity with train_stages_v3.py, $name', (variant) => {
  const trace = stageTraceV3(nightSamples(variant.beats), T0, epochs);

  it('computes the same inputs per epoch', () => {
    expect(trace?.features).toHaveLength(epochs);
    fixture.featureEpochs.forEach((k, i) => close(trace?.features[k] ?? [], variant.features[i] ?? []));
  });

  it('gives the same first-network log-probabilities', () => {
    fixture.featureEpochs.forEach((k, i) => close(trace?.firstLogP[k] ?? [], variant.firstLogP[i] ?? []));
  });

  it('computes the same second-network inputs', () => {
    fixture.featureEpochs.forEach((k, i) => close(trace?.secondFeatures[k] ?? [], variant.secondFeatures[i] ?? []));
  });

  it('smooths to the same posterior', () => {
    expect(trace?.posterior).toHaveLength(variant.posterior.length);
    variant.posterior.forEach((expected, k) => close(trace?.posterior[k] ?? [], expected));
  });

  it('labels the whole night like the reference', () => {
    const result = classifyStagesV3(nightSamples(variant.beats), [span]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.algo).toBe(CANDIDATE_ALGO.stages);
    const expected = variant.stages.flatMap((stage, k) => (stage === null ? [] : [{ t: T0 + k * STAGE_EPOCH_S, stage }]));
    expect(result.value.epochs).toEqual(expected);
    const totals = result.value.totals;
    expect(totals.wake + totals.light + totals.deep + totals.rem).toBe(expected.length * STAGE_EPOCH_S);
    expect(result.coverage).toBeCloseTo(expected.length / epochs, 9);
  });
});

describe('sleep stages v3, behaviour', () => {
  it('keeps only epochs inside the sleep periods', () => {
    const first = { onset: T0, offset: T0 + 3599 };
    const second = { onset: T0 + 7200, offset: span.offset };
    const result = classifyStagesV3(nightSamples(), [second, first]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.algo).toBe(CANDIDATE_ALGO.stages);
    expect(result.value.epochs.every((e) => e.t + STAGE_EPOCH_S <= first.offset + 1 || e.t >= second.onset)).toBe(true);
    expect(result.value.epochs[0]?.t).toBe(T0);
  });

  it('gives the same reasons as the standard model, under its own algo id', () => {
    const noHr = nightSamples().map((s) => ({ ...s, hr: null }));
    const noMotion = nightSamples().map((s) => ({ ...s, motionG: null }));
    const sparse = nightSamples().map((s, i) => (i % 30 < 25 && i > 3600 ? { ...s, hr: null } : s));
    const cases: [Sample[], StageSpan[], string][] = [
      [nightSamples(), [], 'no-sleep'],
      [nightSamples(), [{ onset: T0, offset: T0 + 10 }], 'no-sleep'],
      [noHr, [span], 'missing-signal'],
      [noMotion, [span], 'missing-signal'],
      [sparse, [span], 'low-coverage'],
    ];
    for (const [samples, spans, reason] of cases) {
      const standard = classifyStages(samples, spans);
      expect(standard).toMatchObject({ ok: false, reason });
      expect(classifyStagesV3(samples, spans)).toEqual({ ...standard, algo: CANDIDATE_ALGO.stages });
    }
  });

  it('returns no trace without heart rate and motion', () => {
    expect(stageTraceV3(nightSamples().map((s) => ({ ...s, motionG: null })), T0, epochs)).toBeNull();
  });
});

describe('stageValidationOf', () => {
  it('gives the lab result of the model that staged the night', () => {
    expect(stageValidationOf(CANDIDATE_ALGO.stages)).toEqual({ subjects: STAGE_V3_VALIDATION.lab.nights, accuracy: STAGE_V3_VALIDATION.lab.accuracy, kappa: STAGE_V3_VALIDATION.lab.kappa });
    expect(stageValidationOf(ALGO.stages)).toEqual({ subjects: STAGE_VALIDATION.subjects, accuracy: STAGE_VALIDATION.accuracy, kappa: STAGE_VALIDATION.kappa });
    expect(stageValidationOf(undefined)).toEqual(stageValidationOf(ALGO.stages));
  });
});
