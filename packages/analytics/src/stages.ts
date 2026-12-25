import { itemAt, noItem } from './guards';
import { CLASS_COUNT, numericKernels } from './kernels';
import type { DenseNet } from './kernels';
import { sortedUnique } from './series';
import { STAGE_EPOCH_S, epochSeries, hasSignal, stageFeatures } from './stageFeatures';
import type { EpochSeries, StageFeatures } from './stageFeatures';
import { STAGE_MODEL } from './stagesModel';
import { CANDIDATE_ALGO, fail, succeed } from './types';
import type { Outcome, Sample } from './types';

/**
 * Sleep stages version 2, OpenHoop's own method (parity C). Finished nights use version 3 (stagesV3.ts) unless this one is chosen; a
 * night in progress always uses the live network here.
 *
 * Not the vendor's stages and not a polysomnogram.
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
 * 2021, ECG, no motion). Only the coefficients ship here. None of the three has wrist motion and beat intervals at once.
 */

export type SleepStage = (typeof STAGE_MODEL.classes)[number];
export const SLEEP_STAGES: readonly SleepStage[] = STAGE_MODEL.classes;
export const STAGE_MIN_COVERAGE = 0.8;
export { STAGE_EPOCH_S, STAGE_MIN_VALID_S } from './stageFeatures';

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

export interface StageHmm {
  readonly prior: readonly number[];
  readonly transition: readonly (readonly number[])[];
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

interface CompiledNetwork {
  readonly count: number;
  readonly beatsFrom: number;
  readonly mean: Float64Array;
  readonly scale: Float64Array;
  readonly priorAdjust: Float64Array;
  readonly nets: readonly DenseNet[];
}

const compiledCache = new WeakMap<StageNetwork, CompiledNetwork>();

function compileNetwork(model: StageNetwork): CompiledNetwork {
  const hit = compiledCache.get(model);
  if (hit !== undefined) return hit;
  const count = model.features.length;
  const mean = Float64Array.from(model.mean);
  const scale = Float64Array.from(model.scale);
  const priorAdjust = new Float64Array(CLASS_COUNT);
  for (let c = 0; c < CLASS_COUNT; c++) {
    priorAdjust[c] = (model.priorPower[c] ?? 0) * Math.log(STAGE_MODEL.prior[c] ?? 1);
  }
  const nets: DenseNet[] = model.nets.map((net) => {
    const hiddenLen = net.hidden.length;
    const inLen = net.hidden[0]?.length ?? 0;
    const hiddenW = new Float64Array(hiddenLen * inLen);
    for (let h = 0; h < hiddenLen; h++) {
      const row = net.hidden[h];
      if (row === undefined) continue;
      const off = h * inLen;
      for (let i = 0; i < inLen; i++) hiddenW[off + i] = row[i] ?? 0;
    }
    const outputW = new Float64Array(CLASS_COUNT * hiddenLen);
    for (let c = 0; c < CLASS_COUNT; c++) {
      const row = net.output[c];
      if (row === undefined) continue;
      const off = c * hiddenLen;
      for (let h = 0; h < hiddenLen; h++) outputW[off + h] = row[h] ?? 0;
    }
    return {
      hiddenW,
      hiddenBias: Float64Array.from(net.hiddenBias),
      outputW,
      outputBias: Float64Array.from(net.outputBias),
    };
  });
  const compiled: CompiledNetwork = { count, beatsFrom: model.beatsFrom, mean, scale, priorAdjust, nets };
  compiledCache.set(model, compiled);
  return compiled;
}

function addLogSoftmax(logits: Float64Array, totals: Float64Array): void {
  for (let at = 0; at + 3 < logits.length; at += CLASS_COUNT) {
    const l0 = logits[at];
    const l1 = logits[at + 1];
    const l2 = logits[at + 2];
    const l3 = logits[at + 3];
    const t0 = totals[at];
    const t1 = totals[at + 1];
    const t2 = totals[at + 2];
    const t3 = totals[at + 3];
    if (l0 === undefined || l1 === undefined || l2 === undefined || l3 === undefined) throw noItem(at + 3, logits.length);
    if (t0 === undefined || t1 === undefined || t2 === undefined || t3 === undefined) throw noItem(at + 3, totals.length);
    let top = l0 > l1 ? l0 : l1;
    if (l2 > top) top = l2;
    if (l3 > top) top = l3;
    const logSum = Math.log(Math.exp(l0 - top) + Math.exp(l1 - top) + Math.exp(l2 - top) + Math.exp(l3 - top));
    totals[at] = t0 + l0 - top - logSum;
    totals[at + 1] = t1 + l1 - top - logSum;
    totals[at + 2] = t2 + l2 - top - logSum;
    totals[at + 3] = t3 + l3 - top - logSum;
  }
}

function emissions(model: StageNetwork, features: StageFeatures): number[][] {
  const compiled = compileNetwork(model);
  const { count, beatsFrom, mean, scale, priorAdjust, nets } = compiled;
  const cap = STAGE_MODEL.inputCap;
  const temper = STAGE_MODEL.temper;
  const netCount = nets.length;
  const rows = features.rows;
  const picked: number[] = [];
  for (let k = 0; k < rows.length; k++) if (features.scored[k] === true) picked.push(k);
  const out = Array.from(rows, () => [1, 1, 1, 1]);
  if (picked.length === 0) return out;
  const inLen = count + 2;
  const inputs = new Float64Array(picked.length * inLen);
  for (let i = 0; i < picked.length; i++) {
    const row = itemAt(rows, itemAt(picked, i));
    const from = i * inLen;
    for (let f = 0; f < count; f++) {
      const x = row[f];
      const m = mean[f];
      const s = scale[f];
      if (x === undefined || m === undefined || s === undefined) throw noItem(f, count);
      const z = (x - m) / s;
      inputs[from + f] = Number.isFinite(z) ? (z < -cap ? -cap : z > cap ? cap : z) : 0;
    }
    inputs[from + count] = 1;
    inputs[from + count + 1] = Number.isFinite(row[beatsFrom] ?? Number.NaN) ? 1 : 0;
  }
  const logits = new Float64Array(picked.length * CLASS_COUNT);
  const totals = new Float64Array(picked.length * CLASS_COUNT);
  for (const net of nets) {
    numericKernels().logits(net, STAGE_MODEL.weightUnit, inputs, logits);
    addLogSoftmax(logits, totals);
  }
  for (let i = 0; i < picked.length; i++) {
    const at = i * CLASS_COUNT;
    const t0 = totals[at];
    const t1 = totals[at + 1];
    const t2 = totals[at + 2];
    const t3 = totals[at + 3];
    if (t0 === undefined || t1 === undefined || t2 === undefined || t3 === undefined) throw noItem(at + 3, totals.length);
    const p0 = priorAdjust[0];
    const p1 = priorAdjust[1];
    const p2 = priorAdjust[2];
    const p3 = priorAdjust[3];
    if (p0 === undefined || p1 === undefined || p2 === undefined || p3 === undefined) throw noItem(3, priorAdjust.length);
    const e0 = temper * (t0 / netCount - p0);
    const e1 = temper * (t1 / netCount - p1);
    const e2 = temper * (t2 / netCount - p2);
    const e3 = temper * (t3 / netCount - p3);
    let top = e0 > e1 ? e0 : e1;
    if (e2 > top) top = e2;
    if (e3 > top) top = e3;
    out[itemAt(picked, i)] = [Math.exp(e0 - top), Math.exp(e1 - top), Math.exp(e2 - top), Math.exp(e3 - top)];
  }
  return out;
}

export function forward(emissions: readonly number[][], hmm: StageHmm = STAGE_MODEL): number[][] {
  const n = emissions.length;
  const alpha = new Array<number[]>(n);
  if (n === 0) return alpha;
  const p = hmm.prior;
  const tr = hmm.transition;
  const t0 = tr[0] ?? [];
  const t1 = tr[1] ?? [];
  const t2 = tr[2] ?? [];
  const t3 = tr[3] ?? [];
  const t00 = t0[0] ?? 0, t01 = t0[1] ?? 0, t02 = t0[2] ?? 0, t03 = t0[3] ?? 0;
  const t10 = t1[0] ?? 0, t11 = t1[1] ?? 0, t12 = t1[2] ?? 0, t13 = t1[3] ?? 0;
  const t20 = t2[0] ?? 0, t21 = t2[1] ?? 0, t22 = t2[2] ?? 0, t23 = t2[3] ?? 0;
  const t30 = t3[0] ?? 0, t31 = t3[1] ?? 0, t32 = t3[2] ?? 0, t33 = t3[3] ?? 0;

  let a0 = (p[0] ?? 0) * ((emissions[0]?.[0]) ?? 1);
  let a1 = (p[1] ?? 0) * ((emissions[0]?.[1]) ?? 1);
  let a2 = (p[2] ?? 0) * ((emissions[0]?.[2]) ?? 1);
  let a3 = (p[3] ?? 0) * ((emissions[0]?.[3]) ?? 1);
  let sum = a0 + a1 + a2 + a3;
  a0 /= sum;
  a1 /= sum;
  a2 /= sum;
  a3 /= sum;
  alpha[0] = [a0, a1, a2, a3];

  for (let k = 1; k < n; k++) {
    const em = emissions[k];
    if (em === undefined) throw noItem(k, n);
    const p0 = a0 * t00 + a1 * t10 + a2 * t20 + a3 * t30;
    const p1 = a0 * t01 + a1 * t11 + a2 * t21 + a3 * t31;
    const p2 = a0 * t02 + a1 * t12 + a2 * t22 + a3 * t32;
    const p3 = a0 * t03 + a1 * t13 + a2 * t23 + a3 * t33;
    a0 = p0 * (em[0] ?? 1);
    a1 = p1 * (em[1] ?? 1);
    a2 = p2 * (em[2] ?? 1);
    a3 = p3 * (em[3] ?? 1);
    sum = a0 + a1 + a2 + a3;
    a0 /= sum;
    a1 /= sum;
    a2 /= sum;
    a3 /= sum;
    alpha[k] = [a0, a1, a2, a3];
  }
  return alpha;
}

export function forwardBackward(emissions: readonly number[][], hmm: StageHmm = STAGE_MODEL): number[][] {
  const n = emissions.length;
  const alpha = forward(emissions, hmm);
  if (n === 0) return alpha;
  const tr = hmm.transition;
  const t0 = tr[0] ?? [];
  const t1 = tr[1] ?? [];
  const t2 = tr[2] ?? [];
  const t3 = tr[3] ?? [];
  const t00 = t0[0] ?? 0, t01 = t0[1] ?? 0, t02 = t0[2] ?? 0, t03 = t0[3] ?? 0;
  const t10 = t1[0] ?? 0, t11 = t1[1] ?? 0, t12 = t1[2] ?? 0, t13 = t1[3] ?? 0;
  const t20 = t2[0] ?? 0, t21 = t2[1] ?? 0, t22 = t2[2] ?? 0, t23 = t2[3] ?? 0;
  const t30 = t3[0] ?? 0, t31 = t3[1] ?? 0, t32 = t3[2] ?? 0, t33 = t3[3] ?? 0;

  const out = new Array<number[]>(n);
  let b0 = 1, b1 = 1, b2 = 1, b3 = 1;
  {
    const a = itemAt(alpha, n - 1);
    const g0 = itemAt(a, 0) * b0;
    const g1 = itemAt(a, 1) * b1;
    const g2 = itemAt(a, 2) * b2;
    const g3 = itemAt(a, 3) * b3;
    const s = g0 + g1 + g2 + g3;
    out[n - 1] = [g0 / s, g1 / s, g2 / s, g3 / s];
  }
  for (let k = n - 2; k >= 0; k--) {
    const next = emissions[k + 1];
    if (next === undefined) throw noItem(k + 1, n);
    const nx0 = next[0] ?? 1;
    const nx1 = next[1] ?? 1;
    const nx2 = next[2] ?? 1;
    const nx3 = next[3] ?? 1;
    const nb0 = t00 * nx0 * b0 + t01 * nx1 * b1 + t02 * nx2 * b2 + t03 * nx3 * b3;
    const nb1 = t10 * nx0 * b0 + t11 * nx1 * b1 + t12 * nx2 * b2 + t13 * nx3 * b3;
    const nb2 = t20 * nx0 * b0 + t21 * nx1 * b1 + t22 * nx2 * b2 + t23 * nx3 * b3;
    const nb3 = t30 * nx0 * b0 + t31 * nx1 * b1 + t32 * nx2 * b2 + t33 * nx3 * b3;
    const bs = nb0 + nb1 + nb2 + nb3;
    b0 = nb0 / bs;
    b1 = nb1 / bs;
    b2 = nb2 / bs;
    b3 = nb3 / bs;
    const a = alpha[k];
    if (a === undefined) throw noItem(k, n);
    const a0 = a[0];
    const a1 = a[1];
    const a2 = a[2];
    const a3 = a[3];
    if (a0 === undefined || a1 === undefined || a2 === undefined || a3 === undefined) throw noItem(3, a.length);
    const g0 = a0 * b0;
    const g1 = a1 * b1;
    const g2 = a2 * b2;
    const g3 = a3 * b3;
    const s = g0 + g1 + g2 + g3;
    out[k] = [g0 / s, g1 / s, g2 / s, g3 / s];
  }
  return out;
}

function argmax(values: readonly number[]): number {
  let best = 0;
  for (let i = 1; i < values.length; i++) if ((values[i] ?? -Infinity) > (values[best] ?? -Infinity)) best = i;
  return best;
}

function stageAt(index: number): SleepStage {
  return SLEEP_STAGES[index] ?? 'light';
}

function nightLabels(posterior: readonly number[][], picked: readonly number[], wakeShare: number): SleepStage[] {
  const wakeOf = (k: number): number => posterior[k]?.[0] ?? 0;
  let expected = 0;
  for (const k of picked) expected += wakeOf(k);
  const count = Math.floor(wakeShare * expected + 0.5);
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

export interface NightPosterior {
  scored: readonly boolean[];
  posterior: readonly number[][];
}

/** How a finished-night model turns the night's samples into smoothed probabilities, and its awake rule. */
export interface NightStager {
  algo: string;
  wakeShare: number;
  posterior: (rows: readonly Sample[], series: EpochSeries, onset: number) => NightPosterior;
}

/** The period, coverage and awake rules shared by the finished-night models. */
export function stageNight(samples: readonly Sample[], spans: readonly StageSpan[], stager: NightStager): Outcome<StagedNight> {
  const { algo } = stager;
  const sorted = spans.slice().sort((a, b) => a.onset - b.onset);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (first === undefined || last === undefined) return fail('no-sleep', algo);
  const onset = first.onset;
  const count = Math.floor((last.offset + 1 - onset) / STAGE_EPOCH_S);
  if (count <= 0) return fail('no-sleep', algo);
  const rows = sortedUnique(samples);
  const series = epochSeries(rows, onset, count);
  if (!hasSignal(series)) return fail('missing-signal', algo);
  const { scored, posterior } = stager.posterior(rows, series, onset);
  const inside = (t: number): boolean => sorted.some((s) => t >= s.onset && t + STAGE_EPOCH_S <= s.offset + 1);
  const picked: number[] = [];
  let expected = 0;
  for (let k = 0; k < count; k++) {
    if (!inside(onset + k * STAGE_EPOCH_S)) continue;
    expected++;
    if (scored[k] === true && posterior[k] !== undefined) picked.push(k);
  }
  if (expected === 0) return fail('no-sleep', algo);
  const coverage = picked.length / expected;
  if (coverage < STAGE_MIN_COVERAGE) return fail('low-coverage', algo);
  const totals: StageTotals = { wake: 0, light: 0, deep: 0, rem: 0 };
  const labels = nightLabels(posterior, picked, stager.wakeShare);
  const epochs: StageEpoch[] = picked.map((k, i) => {
    const stage = labels[i] ?? 'light';
    totals[stage] += STAGE_EPOCH_S;
    return { t: onset + k * STAGE_EPOCH_S, stage };
  });
  return succeed({ epochs, totals }, coverage, algo);
}

const STANDARD_NIGHT: NightStager = {
  algo: CANDIDATE_ALGO.stagesV2,
  wakeShare: STAGE_MODEL.wakeShare,
  posterior: (rows, series, onset) => {
    const features = stageFeatures(rows, series, onset, STAGE_MODEL.night.features, false);
    return { scored: features.scored, posterior: forwardBackward(emissions(STAGE_MODEL.night, features)) };
  },
};

export function classifyStages(samples: readonly Sample[], spans: readonly StageSpan[]): Outcome<StagedNight> {
  return stageNight(samples, spans, STANDARD_NIGHT);
}

/**
 * Stages for a night that is still going on, for example a smart-wake window. Uses the samples from `onset` to `now`
 * only: the windows end at the epoch, the references are the epochs so far and the smoothing runs forward, so nothing
 * depends on samples after `now`. Returns the last `count` scored epochs, oldest first.
 */
export function classifyRecentStages(samples: readonly Sample[], onset: number, now: number, count = 10): Outcome<RecentStageEpoch[]> {
  const epochs = Math.floor((now - onset) / STAGE_EPOCH_S);
  if (epochs <= 0) return fail('no-sleep', CANDIDATE_ALGO.stagesV2);
  const rows = sortedUnique(samples);
  const series = epochSeries(rows, onset, epochs);
  if (!hasSignal(series)) return fail('missing-signal', CANDIDATE_ALGO.stagesV2);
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
  if (out.length === 0) return fail('low-coverage', CANDIDATE_ALGO.stagesV2);
  return succeed(out, out.length / Math.min(count, epochs), CANDIDATE_ALGO.stagesV2);
}

export const STAGE_VALIDATION = STAGE_MODEL.validation;
