import { sortedUnique } from './series';
import { STAGE_EPOCH_S, epochSeries, hasSignal, stageFeatures } from './stageFeatures';
import type { StageFeatures } from './stageFeatures';
import { STAGE_MODEL } from './stagesModel';
import { ALGO, fail, succeed } from './types';
import type { Outcome, Sample } from './types';

/**
 * Sleep stages, OpenHoop's own method (parity C). Not the vendor's stages and not a polysomnogram.
 *
 * Thirty-second epochs from three signals the band delivers: heart rate, wrist motion and beat intervals. Every feature is
 * expressed against the night itself: heart rate against its median of the hour on either side, its variability and the motion
 * against the night's medians and ranks, and the beat measures (stageBeats.ts) against their night medians, so slow drifts and
 * constant differences between sensors cancel. A small neural network (one hidden layer) turns the features of an epoch into wake /
 * light (N1+N2) / deep (N3) / REM probabilities; epochs without enough beats use heart rate and motion only. A four-state hidden
 * Markov model with transition rates counted on the sleep-accel people smooths them.
 *
 * A finished night uses windows on both sides of the epoch and smooths forward and backward. Its wake epochs are the ones most
 * likely awake, as many as the night's summed wake probability times a share chosen by cross-validation; the others take their
 * most likely sleep stage. A night in progress has its own network on windows and references of the epochs so far, smooths
 * forward only and takes the most likely stage.
 *
 * Fitted with packages/analytics/test/train_stages.py on three open datasets: sleep-accel (Walch 2019, watch heart rate and wrist
 * acceleration), BOAS (López-Larraz 2024, finger pulse and head motion; only wake / NREM / REM of its labels) and HMC (Alvarez-Estevez
 * 2021, ECG, no motion). Only the coefficients ship here. No dataset has wrist motion and beat intervals with lab stages at once.
 */

export type SleepStage = (typeof STAGE_MODEL.classes)[number];
export const SLEEP_STAGES: readonly SleepStage[] = STAGE_MODEL.classes;
export const STAGE_MIN_COVERAGE = 0.8;
export { STAGE_EPOCH_S, STAGE_MIN_VALID_S } from './stageFeatures';

const CLASS_COUNT = 4;

export type StageProbabilities = readonly [number, number, number, number];

export interface StageEpoch {
  t: number;
  stage: SleepStage;
}

export interface RecentStageEpoch extends StageEpoch {
  probabilities: StageProbabilities;
}

export type StageTotals = Record<SleepStage, number>;

export interface StagedNight {
  epochs: StageEpoch[];
  totals: StageTotals;
}

export interface StageSpan {
  onset: number;
  offset: number;
}

interface StageNet {
  readonly hidden: readonly (readonly number[])[];
  readonly hiddenBias: readonly number[];
  readonly output: readonly (readonly number[])[];
  readonly outputBias: readonly number[];
}

interface StageNetwork {
  readonly features: readonly string[];
  readonly beatsFrom: number;
  readonly priorPower: readonly number[];
  readonly mean: readonly number[];
  readonly scale: readonly number[];
  readonly nets: readonly StageNet[];
}

function normalize(values: number[]): number[] {
  let sum = 0;
  for (const v of values) sum += v;
  return values.map((v) => v / sum);
}

function networkInput(model: StageNetwork, row: Float64Array): Float64Array {
  const count = model.features.length;
  const input = new Float64Array(count + 2);
  for (let f = 0; f < count; f++) {
    const z = ((row[f] ?? Number.NaN) - (model.mean[f] ?? 0)) / (model.scale[f] ?? 1);
    input[f] = Number.isFinite(z) ? Math.min(Math.max(z, -STAGE_MODEL.inputCap), STAGE_MODEL.inputCap) : 0;
  }
  input[count] = 1;
  input[count + 1] = Number.isFinite(row[model.beatsFrom] ?? Number.NaN) ? 1 : 0;
  return input;
}

function weighted(weights: readonly number[], input: Float64Array, bias: number): number {
  let sum = bias;
  const count = weights.length;
  for (let i = 0; i < count; i++) sum += (weights[i] ?? 0) * (input[i] ?? 0);
  return sum * STAGE_MODEL.weightUnit;
}

function addLogProbabilities(net: StageNet, input: Float64Array, total: number[]): void {
  const hidden = new Float64Array(net.hidden.length);
  net.hidden.forEach((row, h) => {
    hidden[h] = Math.max(weighted(row, input, net.hiddenBias[h] ?? 0), 0);
  });
  const logits = net.output.map((row, c) => weighted(row, hidden, net.outputBias[c] ?? 0));
  const top = Math.max(...logits);
  let sum = 0;
  for (const v of logits) sum += Math.exp(v - top);
  logits.forEach((v, c) => {
    total[c] = (total[c] ?? 0) + v - top - Math.log(sum);
  });
}

function emission(model: StageNetwork, row: Float64Array, scored: boolean): number[] {
  if (!scored) return new Array<number>(CLASS_COUNT).fill(1);
  const total = new Array<number>(CLASS_COUNT).fill(0);
  const input = networkInput(model, row);
  for (const net of model.nets) addLogProbabilities(net, input, total);
  const e = total.map((v, c) => STAGE_MODEL.temper * (v / model.nets.length - (model.priorPower[c] ?? 0) * Math.log(STAGE_MODEL.prior[c] ?? 1)));
  const top = Math.max(...e);
  return e.map((v) => Math.exp(v - top));
}

function emissions(model: StageNetwork, features: StageFeatures): number[][] {
  return features.rows.map((row, k) => emission(model, row, features.scored[k] === true));
}

function forward(emissions: readonly number[][]): number[][] {
  const alpha: number[][] = [];
  emissions.forEach((em, k) => {
    const prev = alpha[k - 1];
    const pred =
      prev === undefined
        ? [...STAGE_MODEL.prior]
        : STAGE_MODEL.transition.map((_, j) => prev.reduce((acc, a, i) => acc + a * (STAGE_MODEL.transition[i]?.[j] ?? 0), 0));
    alpha.push(normalize(pred.map((v, c) => v * (em[c] ?? 1))));
  });
  return alpha;
}

function forwardBackward(emissions: readonly number[][]): number[][] {
  const alpha = forward(emissions);
  const beta: number[][] = emissions.map(() => new Array<number>(CLASS_COUNT).fill(1));
  for (let k = emissions.length - 2; k >= 0; k--) {
    const next = emissions[k + 1] ?? [];
    const after = beta[k + 1] ?? [];
    beta[k] = normalize(
      STAGE_MODEL.transition.map((row) => row.reduce((acc, p, j) => acc + p * (next[j] ?? 1) * (after[j] ?? 1), 0)),
    );
  }
  return alpha.map((a, k) => normalize(a.map((v, c) => v * (beta[k]?.[c] ?? 1))));
}

function argmax(values: readonly number[]): number {
  let best = 0;
  for (let i = 1; i < values.length; i++) if ((values[i] ?? -Infinity) > (values[best] ?? -Infinity)) best = i;
  return best;
}

function stageAt(index: number): SleepStage {
  return SLEEP_STAGES[index] ?? 'light';
}

function nightLabels(posterior: readonly number[][], picked: readonly number[]): SleepStage[] {
  const wakeOf = (k: number): number => posterior[k]?.[0] ?? 0;
  let expected = 0;
  for (const k of picked) expected += wakeOf(k);
  const count = Math.floor(STAGE_MODEL.wakeShare * expected + 0.5);
  const awake = new Set(
    picked
      .slice()
      .sort((a, b) => wakeOf(b) - wakeOf(a) || a - b)
      .slice(0, count),
  );
  return picked.map((k) => (awake.has(k) ? 'wake' : stageAt(1 + argmax((posterior[k] ?? []).slice(1)))));
}

export interface StageTrace {
  features: number[][];
  scored: boolean[];
  posterior: number[][];
}

/** The features and smoothed probabilities behind the stages, for the parity tests; `live` gives the filtered ones. */
export function stageTrace(samples: readonly Sample[], onset: number, epochs: number, live = false): StageTrace | null {
  const rows = sortedUnique(samples);
  const series = epochSeries(rows, onset, epochs);
  if (!hasSignal(series)) return null;
  const model: StageNetwork = live ? STAGE_MODEL.live : STAGE_MODEL.night;
  const features = stageFeatures(rows, series, onset, model.features, live);
  const em = emissions(model, features);
  return { features: features.rows.map((row) => [...row]), scored: features.scored, posterior: live ? forward(em) : forwardBackward(em) };
}

export function classifyStages(samples: readonly Sample[], spans: readonly StageSpan[]): Outcome<StagedNight> {
  const sorted = spans.slice().sort((a, b) => a.onset - b.onset);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (first === undefined || last === undefined) return fail('no-sleep', ALGO.stages);
  const onset = first.onset;
  const count = Math.floor((last.offset + 1 - onset) / STAGE_EPOCH_S);
  if (count <= 0) return fail('no-sleep', ALGO.stages);
  const rows = sortedUnique(samples);
  const series = epochSeries(rows, onset, count);
  if (!hasSignal(series)) return fail('missing-signal', ALGO.stages);
  const features = stageFeatures(rows, series, onset, STAGE_MODEL.night.features, false);
  const posterior = forwardBackward(emissions(STAGE_MODEL.night, features));
  const inside = (t: number): boolean => sorted.some((s) => t >= s.onset && t + STAGE_EPOCH_S <= s.offset + 1);
  const picked: number[] = [];
  let expected = 0;
  for (let k = 0; k < count; k++) {
    if (!inside(onset + k * STAGE_EPOCH_S)) continue;
    expected++;
    if (features.scored[k] === true && posterior[k] !== undefined) picked.push(k);
  }
  if (expected === 0) return fail('no-sleep', ALGO.stages);
  const coverage = picked.length / expected;
  if (coverage < STAGE_MIN_COVERAGE) return fail('low-coverage', ALGO.stages);
  const totals: StageTotals = { wake: 0, light: 0, deep: 0, rem: 0 };
  const labels = nightLabels(posterior, picked);
  const epochs: StageEpoch[] = picked.map((k, i) => {
    const stage = labels[i] ?? 'light';
    totals[stage] += STAGE_EPOCH_S;
    return { t: onset + k * STAGE_EPOCH_S, stage };
  });
  return succeed({ epochs, totals }, coverage, ALGO.stages);
}

/**
 * Stages for a night that is still going on, for example a smart-wake window. Uses the samples from `onset` to `now`
 * only: the windows end at the epoch, the references are the epochs so far and the smoothing runs forward, so nothing
 * depends on samples after `now`. Returns the last `count` scored epochs, oldest first.
 */
export function classifyRecentStages(samples: readonly Sample[], onset: number, now: number, count = 10): Outcome<RecentStageEpoch[]> {
  const epochs = Math.floor((now - onset) / STAGE_EPOCH_S);
  if (epochs <= 0) return fail('no-sleep', ALGO.stages);
  const rows = sortedUnique(samples);
  const series = epochSeries(rows, onset, epochs);
  if (!hasSignal(series)) return fail('missing-signal', ALGO.stages);
  const features = stageFeatures(rows, series, onset, STAGE_MODEL.live.features, true);
  const alpha = forward(emissions(STAGE_MODEL.live, features));
  const out: RecentStageEpoch[] = [];
  for (let k = Math.max(0, epochs - count); k < epochs; k++) {
    const a = alpha[k];
    if (features.scored[k] !== true || a === undefined) continue;
    out.push({
      t: onset + k * STAGE_EPOCH_S,
      stage: stageAt(argmax(a)),
      probabilities: [a[0] ?? 0, a[1] ?? 0, a[2] ?? 0, a[3] ?? 0],
    });
  }
  if (out.length === 0) return fail('low-coverage', ALGO.stages);
  return succeed(out, out.length / Math.min(count, epochs), ALGO.stages);
}

export const STAGE_VALIDATION = STAGE_MODEL.validation;
