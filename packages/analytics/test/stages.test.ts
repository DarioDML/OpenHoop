import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CANDIDATE_ALGO, STAGE_EPOCH_S, classifyRecentStages, classifyStages, stageTrace } from '../src';
import type { Sample, SleepStage } from '../src';
import { sample } from './helpers';

interface Fixture {
  hr: (number | null)[];
  motion: (number | null)[];
  beats: [number, number][];
  featureEpochs: number[];
  features: (number | null)[][];
  stages: (SleepStage | null)[];
  posterior: number[][];
  posteriorWithoutBeats: number[][];
  partialCutEpochs: number;
  partialFeatures: (number | null)[][];
  partialLast: number[];
}

const fixture = JSON.parse(readFileSync(new URL('./fixtures/stages-parity.json', import.meta.url), 'utf8')) as Fixture;
const T0 = 1_764_000_000;
const TOL = 1e-6;

const beatsAt = new Map<number, number[]>();
for (const [second, rr] of fixture.beats) beatsAt.set(second, [...(beatsAt.get(second) ?? []), rr]);

function nightSamples(scaleMotion = 1, beats = true): Sample[] {
  return fixture.hr.map((hr, i) => {
    const m = fixture.motion[i] ?? null;
    return sample(T0 + i, { hr, rr: beats ? (beatsAt.get(i) ?? []) : [], motionG: m === null ? null : m * scaleMotion, state: 'SLEEP' });
  });
}

const epochs = Math.floor(fixture.hr.length / STAGE_EPOCH_S);
const span = { onset: T0, offset: T0 + fixture.hr.length - 1 };

function close(actual: readonly number[], expected: readonly (number | null)[]): void {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((v, i) => {
    const e = expected[i] ?? null;
    if (e === null) expect(v).toBeNaN();
    else expect(Math.abs(v - e)).toBeLessThan(TOL);
  });
}

describe('sleep stages, parity with train_stages.py', () => {
  const trace = stageTrace(nightSamples(), T0, epochs);

  it('computes the same features per epoch', () => {
    expect(trace?.features).toHaveLength(epochs);
    fixture.featureEpochs.forEach((k, i) => close(trace?.features[k] ?? [], fixture.features[i] ?? []));
  });

  it('smooths to the same posterior', () => {
    fixture.posterior.forEach((expected, k) => close(trace?.posterior[k] ?? [], expected));
  });

  it('gives the same posterior on heart rate and motion alone when the night has no beats', () => {
    const bare = stageTrace(nightSamples(1, false), T0, epochs);
    fixture.featureEpochs.forEach((k, i) => close(bare?.posterior[k] ?? [], fixture.posteriorWithoutBeats[i] ?? []));
  });

  it('labels the whole night like the reference', () => {
    const result = classifyStages(nightSamples(), [span]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.algo).toBe(CANDIDATE_ALGO.stagesV2);
    const expected = fixture.stages.flatMap((stage, k) => (stage === null ? [] : [{ t: T0 + k * STAGE_EPOCH_S, stage }]));
    expect(result.value.epochs).toEqual(expected);
    const total = result.value.totals.wake + result.value.totals.light + result.value.totals.deep + result.value.totals.rem;
    expect(total).toBe(expected.length * STAGE_EPOCH_S);
    expect(result.coverage).toBeCloseTo(expected.length / epochs, 9);
    expect(new Set(expected.map((e) => e.stage))).toEqual(new Set(['wake', 'light', 'deep', 'rem']));
  });

  it('filters a partial night forward only, as the reference does', () => {
    const cut = fixture.partialCutEpochs;
    const now = T0 + cut * STAGE_EPOCH_S;
    const partial = stageTrace(nightSamples().filter((s) => s.t < now), T0, cut, true);
    const tail = partial?.features.slice(-fixture.partialFeatures.length) ?? [];
    fixture.partialFeatures.forEach((expected, i) => close(tail[i] ?? [], expected));
    const result = classifyRecentStages(nightSamples(), T0, now, 3);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const last = result.value[result.value.length - 1];
    expect(last?.t).toBe(now - STAGE_EPOCH_S);
    close(last?.probabilities ?? [], fixture.partialLast);
    expect(result.value.map((e) => e.t)).toEqual([now - 3 * STAGE_EPOCH_S, now - 2 * STAGE_EPOCH_S, now - STAGE_EPOCH_S]);
  });
});

describe('sleep stages, behaviour', () => {
  it('does not change when the motion scale changes', () => {
    const base = classifyStages(nightSamples(), [span]);
    const scaled = classifyStages(nightSamples(4), [span]);
    expect(base.ok && scaled.ok).toBe(true);
    if (base.ok && scaled.ok) expect(scaled.value.epochs).toEqual(base.value.epochs);
  });

  it('falls back to heart rate and motion when the night has too few beats', () => {
    const few = nightSamples().map((s, i) => (i < 1200 ? s : { ...s, rr: [] }));
    expect(classifyStages(few, [span])).toEqual(classifyStages(nightSamples(1, false), [span]));
  });

  it('survives unusable beat intervals', () => {
    const odd = nightSamples().map((s, i) => ({ ...s, rr: i % 3 === 0 ? [Number.NaN, 0, -5, 9000] : [] }));
    const result = classifyStages(odd, [span]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.epochs.length).toBe(fixture.stages.filter((s) => s !== null).length);
  });

  it('does not change when every beat interval is stamped a second later', () => {
    const base = classifyStages(nightSamples(), [span]);
    const later = nightSamples().map((s, i, all) => ({ ...s, rr: all[i - 1]?.rr ?? [] }));
    const shifted = classifyStages(later, [span]);
    expect(base.ok && shifted.ok).toBe(true);
    if (!base.ok || !shifted.ok) return;
    const same = base.value.epochs.filter((e, k) => shifted.value.epochs[k]?.stage === e.stage).length;
    expect(same / base.value.epochs.length).toBeGreaterThan(0.97);
  });

  it('ignores samples after now for a partial night', () => {
    const now = T0 + 300 * STAGE_EPOCH_S;
    const cut = nightSamples().filter((s) => s.t < now);
    expect(classifyRecentStages(nightSamples(), T0, now)).toEqual(classifyRecentStages(cut, T0, now));
  });

  it('keeps only epochs inside the sleep periods', () => {
    const first = { onset: T0, offset: T0 + 3599 };
    const second = { onset: T0 + 7200, offset: span.offset };
    const result = classifyStages(nightSamples(), [second, first]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.epochs.every((e) => e.t + STAGE_EPOCH_S <= first.offset + 1 || e.t >= second.onset)).toBe(true);
    expect(result.value.epochs[0]?.t).toBe(T0);
  });

  it('gives a reason instead of stages when the data cannot support them', () => {
    expect(classifyStages(nightSamples(), [])).toEqual({ ok: false, reason: 'no-sleep', algo: CANDIDATE_ALGO.stagesV2 });
    const noHr = nightSamples().map((s) => ({ ...s, hr: null }));
    expect(classifyStages(noHr, [span])).toEqual({ ok: false, reason: 'missing-signal', algo: CANDIDATE_ALGO.stagesV2 });
    const noMotion = nightSamples().map((s) => ({ ...s, motionG: null }));
    expect(classifyStages(noMotion, [span])).toEqual({ ok: false, reason: 'missing-signal', algo: CANDIDATE_ALGO.stagesV2 });
    const sparse = nightSamples().map((s, i) => (i % 30 < 25 && i > 3600 ? { ...s, hr: null } : s));
    expect(classifyStages(sparse, [span])).toEqual({ ok: false, reason: 'low-coverage', algo: CANDIDATE_ALGO.stagesV2 });
    expect(classifyRecentStages(nightSamples(), T0, T0)).toEqual({ ok: false, reason: 'no-sleep', algo: CANDIDATE_ALGO.stagesV2 });
  });

  it('needs ten seconds of readings in an epoch', () => {
    const rows = nightSamples().slice(0, 40 * STAGE_EPOCH_S).map((s, i) => (i >= 300 && i < 330 && i % 30 >= 9 ? { ...s, hr: null } : s));
    const result = classifyStages(rows, [{ onset: T0, offset: T0 + 40 * STAGE_EPOCH_S - 1 }]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.epochs.map((e) => e.t)).not.toContain(T0 + 10 * STAGE_EPOCH_S);
  });
});
